import { neonAuth, dataApi } from '../integrations/neon/client';
import { Client, ClientInfo, Quote } from '../../types';
import { classifyRemoteError, CREATE_CONTENT_CONFLICT, REVISION_CONFLICT } from '../domain/syncRetry';
import { mapClientRows, quoteSchemaVersionForWrite } from './contracts/records';
import { TRASH_RETENTION_DAYS } from '../domain/trash';
import { withoutUploadedBytes } from '../domain/photoCommands';
import { activeRole, insertWorkspace, rowScope, type RowScope } from './workspace';
import { isQuoteShell, QUOTE_SHELL_WRITE } from '../domain/quoteIndex';

export { rowScope };

// Neon/PostgREST returns status alongside error, not inside it. In particular,
// a 429/503 without a PostgreSQL error code must still be a transient failure.
// Transport failures use status 0; leave those as transport errors. The pinned
// SDK drops response headers, so no Retry-After value can be invented here.
function dataApiError(result: { error: unknown; status?: number }) {
  const { error, status } = result;
  // #55: a refusal may mean the access to a workspace was withdrawn: recheck it.
  if (status === 403) globalThis.dispatchEvent?.(new Event('myllo:access-denied'));
  if (typeof status !== 'number' || status < 100 || status > 599) return error;
  return { ...(error && typeof error === 'object' ? error : { message: String(error) }), status };
}

// A reconciliation read after duplicate-insert can itself fail transiently.
// Return that failure rather than parking an uncertain commit as a conflict.
function throwIfRemoteUncertain(result: { error: unknown; status?: number }) {
  if (!result.error) return;
  const failure = dataApiError(result);
  if (classifyRemoteError(failure).kind !== 'permanent') throw failure;
}


// ---------------------------------------------------------------------------
// Server schema capabilities (#30, #50). Migration 0003 adds `revision` and the
// trash columns. The code may be deployed before the migration is applied, so
// every path that uses them first asks which schema the Data API serves and
// falls back to the baseline behaviour (hard delete after the undo window,
// client-side read-then-write revision check) when the columns are missing.
// ---------------------------------------------------------------------------
export interface ServerFeatures { trash: boolean; revision: boolean }
const LEGACY_FEATURES: ServerFeatures = Object.freeze({ trash: false, revision: false });
const MIGRATED_FEATURES: ServerFeatures = Object.freeze({ trash: true, revision: true });
/** A baseline answer is probed again after this delay, so a later migration is picked up without a reload. */
export const LEGACY_RECHECK_MS = 5 * 60_000;
const FEATURE_HINT_KEY = 'myllo:server-schema';
let featureCache: { value: ServerFeatures; at: number } | null = null;
let featureProbe: Promise<ServerFeatures> | null = null;

/** PostgREST/Postgres answer for a column this schema does not have (42703 in select/filter, PGRST204 in a payload). */
export function isSchemaMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code ?? (error as { error?: { code?: unknown } } | null)?.error?.code;
  return code === '42703' || code === 'PGRST204';
}

function rememberFeatures(value: ServerFeatures): ServerFeatures {
  featureCache = { value, at: Date.now() };
  // A schema flag only (no document data): lets an offline reload know whether
  // a deletion will land in the server trash.
  try { globalThis.localStorage?.setItem(FEATURE_HINT_KEY, value.trash ? '0003' : 'baseline'); } catch { /* optional hint */ }
  return value;
}

/** Last known answer without a request: the cache, else the hint of a previous session, else null (unknown). */
export function knownServerFeatures(): ServerFeatures | null {
  if (featureCache) return featureCache.value;
  try {
    const hint = globalThis.localStorage?.getItem(FEATURE_HINT_KEY);
    if (hint === '0003') return MIGRATED_FEATURES;
    if (hint === 'baseline') return LEGACY_FEATURES;
  } catch { /* no storage */ }
  return null;
}

/** Forget the cached answer (tests; or after an explicit schema change). */
export function resetServerFeatures() { featureCache = null; featureProbe = null; }

/** The migrated schema answered 42703/PGRST204 (rolled back): use the baseline from now on. */
function markLegacy() { rememberFeatures(LEGACY_FEATURES); }

/**
 * Which schema the Data API serves. One owner-scoped read of the new columns:
 * a missing column means the baseline schema; any other failure is thrown
 * (transient: the caller retries later, never guesses a destructive fallback).
 */
export async function getServerFeatures(userId: string): Promise<ServerFeatures> {
  if (featureCache && (featureCache.value.trash || Date.now() - featureCache.at < LEGACY_RECHECK_MS)) return featureCache.value;
  featureProbe ??= (async () => {
    let request: PromiseLike<{ error: unknown; status?: number }>;
    // A Data API client without the query builder methods (an older adapter or
    // a narrow test double) cannot use the new columns: baseline, not cached.
    try { request = dataApi.from('clients').select('id, revision, deleted_at').eq('user_id', userId).limit(1) as never; }
    catch { return LEGACY_FEATURES; }
    let result: { error: unknown; status?: number };
    try { result = await request; }
    catch (error) {
      if (error instanceof TypeError && /is not a function/.test(error.message)) return LEGACY_FEATURES;
      throw error;
    }
    if (result?.error) {
      if (isSchemaMissing(result.error)) return rememberFeatures(LEGACY_FEATURES);
      throw dataApiError(result);
    }
    return rememberFeatures(MIGRATED_FEATURES);
  })().finally(() => { featureProbe = null; });
  return featureProbe;
}

/** Run the migrated variant when the schema has it, else (or after a 42703/PGRST204) the baseline one. */
async function migratedOr<T>(userId: string, migrated: () => Promise<T>, baseline: () => Promise<T>): Promise<T> {
  if (!(await getServerFeatures(userId)).trash) return baseline();
  try { return await migrated(); }
  catch (error) {
    if (!isSchemaMissing(error)) throw error;
    markLegacy();
    return baseline();
  }
}

/**
 * For writes that do not depend on the schema to be correct (an update without
 * an expected revision): no extra request. The migrated variant (which also
 * refuses to edit a row in the trash) runs only when the schema is already
 * known; otherwise the baseline write, which is valid on both schemas.
 */
async function migratedIfKnown<T>(migrated: () => Promise<T>, baseline: () => Promise<T>): Promise<T> {
  if (!knownServerFeatures()?.trash) return baseline();
  try { return await migrated(); }
  catch (error) {
    if (!isSchemaMissing(error)) throw error;
    markLegacy();
    return baseline();
  }
}

/** Write options: the server revision the write is conditioned on (#30). */
export interface WriteOptions { expectedRevision?: number }
/** Filled by the revision-check reads with the server revision they observed (migrated schema only). */
export interface RevisionMeta { revision?: number }
const validRevision = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

const notFound = () => ({ status: 406, code: 'PGRST116', message: 'Record no longer exists' });
const revisionConflict = () => ({ status: 409, code: REVISION_CONFLICT, message: 'Record changed on the server' });

// #55: every row read or write is limited to the active workspace (to the
// account before migration 0004). `rowScope` is called first in each operation.
const own = ([column, value]: RowScope) => ({ [column]: value });

/** Role actions the server refuses to a collaborator (ADR 0011 §5), refused here before any request. */
function requireOwner(userId: string) {
  if (activeRole(userId) !== 'owner') throw { status: 403, code: '42501', message: 'Solo il Titolare dell’impresa può farlo.' };
}

/** Current state of a row on the migrated schema, live or in the trash; null when it does not exist. */
async function rowState(table: 'clients' | 'quotes', id: string, scope: RowScope) {
  const result = await dataApi.from(table).select('id, revision, deleted_at').match({ id, ...own(scope) }).maybeSingle();
  if (result.error) throw dataApiError(result);
  return result.data as { id: string; revision: number; deleted_at: string | null } | null;
}

/**
 * A conditioned write affected no row. Without an expected revision the row is
 * gone (or in the trash): not found. With one, re-read to tell "gone" from
 * "changed by someone else": the stale write becomes an explicit conflict.
 */
async function zeroRows(table: 'clients' | 'quotes', id: string, scope: RowScope, expected?: number) {
  if (!validRevision(expected)) return notFound();
  const row = await rowState(table, id, scope);
  return !row || row.deleted_at ? notFound() : revisionConflict();
}

// Server-managed or server-normalized fields: never part of a create's content.
const SERVER_MANAGED_FIELDS = new Set(['quote_number', 'quoteNumber', 'created_at', 'updated_at', 'user_id']);

// Stable JSON: sorted object keys, undefined members dropped (as JSON/jsonb do).
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const members = Object.keys(record).sort()
    .filter(key => record[key] !== undefined && typeof record[key] !== 'function')
    .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${members.join(',')}}`;
}

function withoutServerFields(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !SERVER_MANAGED_FIELDS.has(key)));
}

/**
 * Content check for a duplicate-insert replay (#29): true only when the row
 * already on the server carries exactly what this create tried to insert,
 * ignoring key order, undefined members and server-managed fields.
 */
export function sameCreatedPayload(attempted: unknown, existing: unknown): boolean {
  return canonicalJson(withoutServerFields(attempted)) === canonicalJson(withoutServerFields(existing));
}

// The id exists for this owner with different content: another device or a
// genuine collision. Classified as a permanent conflict, so the queue keeps the
// entry blocked and visible instead of acknowledging or overwriting it; the
// dedicated code lets the UI explain it and offer an explicit choice.
function createContentConflict(original: unknown) {
  const status = (original as { status?: unknown } | null)?.status;
  return {
    code: CREATE_CONTENT_CONFLICT,
    status: typeof status === 'number' && status >= 400 && status < 500 ? status : 409,
    reason: 'content-mismatch',
    message: 'Esiste già un elemento con lo stesso identificativo ma con contenuto diverso.',
  };
}

// Client text columns are NOT NULL DEFAULT '': an omitted value is stored as ''.
// Keep in sync with the reconciliation select in createClient.
const CLIENT_CONTENT_FIELDS = ['name', 'address', 'city', 'zip', 'province', 'tax_id', 'email', 'phone', 'pdf_language'] as const;
const clientContent = (row: Record<string, unknown>) =>
  Object.fromEntries(CLIENT_CONTENT_FIELDS.map(key => [key, row[key] ?? (key === 'pdf_language' ? 'it' : '')]));

// A local/cached login is not proof of an authorized remote session after a
// suspended tab wakes. Both cache bypasses are needed: the Neon SDK's adapter
// cache (X-Force-Fetch) and the Better Auth server cookie cache.
export async function verifyReplaySession(userId: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const result = await neonAuth.getSession({
      query: { disableCookieCache: true },
      fetchOptions: {
        headers: { 'X-Force-Fetch': 'true' },
        cache: 'no-store',
        signal: controller.signal,
      },
    });
    if (result.error) {
      if (result.error.status === 401 || result.error.status === 403) return false;
      throw new Error('REPLAY_SESSION_UNCERTAIN');
    }
    const session = result.data?.session;
    return result.data?.user?.id === userId && session?.userId === userId &&
      new Date(session.expiresAt).getTime() > Date.now();
  } catch (error) {
    // The pinned Neon adapter can throw a wrapped HTTP error rather than
    // returning result.error. Read only the status; never log auth payloads.
    const status = (error as { error?: { status?: number }; status?: number } | null)?.error?.status ??
      (error as { status?: number } | null)?.status;
    if (status === 401 || status === 403) return false;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// #58a: a list-only shell (index row without content) is never written to the server.
function refuseShell(quote: Quote) {
  if (isQuoteShell(quote)) throw { status: 400, code: QUOTE_SHELL_WRITE, message: 'Documento non caricato: non si salva una riga dell’elenco.' };
}

const sanitizeQuoteForDb = (quote: Quote): Quote & { schemaVersion: number } => {
  refuseShell(quote);
  const sanitizedRooms = (quote.rooms || []).map((room: any) => {
    // Photo bytes stay on the device; every other field, including ones a
    // newer build added, is written back unchanged (#27).
    const sanitizedPhotos = (room.referencePhotos || []).map((p: any) => {
      if (!p || typeof p !== 'object') return p;
      const { dataUrl: _bytes, blobRef: _ref, ...rest } = p;
      return { ...rest, id: p.id, name: p.name };
    });
    return {
      ...room,
      referencePhotos: sanitizedPhotos.length > 0 ? sanitizedPhotos : undefined,
    };
  });

  // #61: once the private storage confirmed a rendering, its bytes leave quote_data.
  const renderingPhotos = quote.renderingPhotos?.map(withoutUploadedBytes);

  return {
    ...quote,
    ...(renderingPhotos ? { renderingPhotos } : {}),
    // Per document (#59): 0.0.3 documents stay at 1, documents using the new pricing get 2;
    // never below the stored version (ADR 0012 §6, guard MY426 of 0005).
    schemaVersion: quoteSchemaVersionForWrite(quote),
    rooms: sanitizedRooms,
  };
};

// Runtime validation of rows and stored payloads lives in ./contracts (ADR 0009, #37).
export { inspectQuoteRecord, SUPPORTED_QUOTE_SCHEMA_VERSION } from './contracts/records';

export const getClientsWithQuotes = async (userId: string): Promise<Client[]> => {
  const [column, value] = await rowScope(userId);
  // Trashed rows (#50) are listed only by the trash view.
  const trash = (await getServerFeatures(userId)).trash;
  let clientsQuery = dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language')
    .eq(column, value);
  if (trash) clientsQuery = clientsQuery.is('deleted_at', null);
  const clientsResult = await clientsQuery.order('created_at', { ascending: false });

  if (clientsResult.error) throw dataApiError(clientsResult);
  const clientsData = clientsResult.data;

  let quotesQuery = dataApi
    .from('quotes')
    .select('id, client_id, quote_data, quote_number, created_at')
    .eq(column, value);
  if (trash) quotesQuery = quotesQuery.is('deleted_at', null);
  const quotesResult = await quotesQuery.order('created_at', { ascending: false });

  if (quotesResult.error) throw dataApiError(quotesResult);
  const quotesData = quotesResult.data;

  // Rows are validated by the contract mappers: unreadable payloads stay read-only and untouched,
  // rows without identity are returned as invalid/orphan instead of crashing the whole archive.
  return mapClientRows(clientsData, quotesData).clients;
};

/**
 * `overwrite` is the user's explicit choice after a content conflict (#29):
 * the existing row of this same owner is updated with this payload instead of
 * blocking. Identity and owner are still verified; nothing is inserted twice.
 */
export interface CreateOptions { overwrite?: boolean }

export const createClient = async (client: ClientInfo, userId: string, options: CreateOptions = {}) => {
  const scope = await rowScope(userId);
  const payload = {
    id: client.id,
    user_id: userId,
    ...insertWorkspace(userId, scope),
    name: client.name,
    address: client.address,
    city: client.city,
    zip: client.zip,
    province: client.province,
    tax_id: client.taxId,
    email: client.email,
    phone: client.phone,
    pdf_language: client.pdfLanguage || 'it',
    created_at: client.createdAt
  };

  const result = await dataApi.from('clients').insert(payload).select().single();
  // A retry after a lost response must acknowledge an already-created record.
  // Never overwrite another request or another account on a uniqueness error.
  // Content is verified too: only an identical earlier commit is acknowledged.
  if (result.error?.code === '23505') {
    const existing = await dataApi.from('clients').select('id, name, address, city, zip, province, tax_id, email, phone, pdf_language')
      .match({ id: client.id, ...own(scope) }).single();
    if (!existing.error && existing.data?.id === client.id) {
      if (sameCreatedPayload(clientContent(payload), clientContent(existing.data))) return existing.data;
      if (options.overwrite) return updateClient(client, userId);
      throw createContentConflict(result);
    }
    throwIfRemoteUncertain(existing);
  }
  if (result.error) throw dataApiError(result);
  return result.data;
};

export const updateClient = async (client: ClientInfo, userId: string, options: WriteOptions = {}) => {
  const scope = await rowScope(userId);
  const payload = {
    name: client.name,
    address: client.address,
    city: client.city,
    zip: client.zip,
    province: client.province,
    tax_id: client.taxId,
    email: client.email,
    phone: client.phone,
    pdf_language: client.pdfLanguage || 'it',
  };

  const write = validRevision(options.expectedRevision) ? (a: () => Promise<any>, b: () => Promise<any>) => migratedOr(userId, a, b) : migratedIfKnown;
  return write(async () => {
    // Never edits a customer in the trash; conditioned on the revision the
    // replay validated, so a write that lost the race affects no row (#30).
    let query = dataApi.from('clients').update(payload).match({ id: client.id, ...own(scope) }).is('deleted_at', null);
    if (validRevision(options.expectedRevision)) query = query.eq('revision', options.expectedRevision);
    const result = await query.select();
    if (result.error) throw dataApiError(result);
    if (!result.data?.length) throw await zeroRows('clients', client.id, scope, options.expectedRevision);
    return result.data[0];
  }, async () => {
    const result = await dataApi
      .from('clients')
      .update(payload)
      .match({ id: client.id, ...own(scope) })
      .select()
      .single();

    if (result.error) throw dataApiError(result);
    return result.data;
  });
};

/**
 * Delete a customer with its quotes. Migrated schema (#50): move it to the
 * trash; the database moves its quotes in the same statement. Baseline: hard
 * delete, as before. An already deleted/trashed customer is confirmed.
 */
export const deleteClient = async (clientId: string, userId: string, options: WriteOptions = {}) => {
  const scope = await rowScope(userId);
  return migratedOr(userId, () => trashRow('clients', clientId, scope, options), () => hardDeleteClient(clientId, scope));
};

async function trashRow(table: 'clients' | 'quotes', id: string, scope: RowScope, options: WriteOptions) {
  let query = dataApi.from(table).update({ deleted_at: new Date().toISOString() }).match({ id, ...own(scope) }).is('deleted_at', null);
  if (validRevision(options.expectedRevision)) query = query.eq('revision', options.expectedRevision);
  const result = await query.select('id');
  if (result.error) throw dataApiError(result);
  if (result.data?.length) return result.data[0];
  if (!validRevision(options.expectedRevision)) return null;
  const row = await rowState(table, id, scope);
  if (!row || row.deleted_at) return null; // already deleted elsewhere: what the deletion wants
  throw revisionConflict();
}

async function hardDeleteClient(clientId: string, scope: RowScope) {
  // Related-quote deletion remains best effort for a definite rejection (the
  // database may cascade). But an uncertain/auth/throttled request must not be
  // followed by another write before its retry; the operation remains queued.
  const related = await dataApi.from('quotes').delete().match({ client_id: clientId, ...own(scope) });
  throwIfRemoteUncertain(related);

  const result = await dataApi.from('clients').delete().match({ id: clientId, ...own(scope) }).select();
  if (result.error) throw dataApiError(result);
  return result.data && result.data.length > 0 ? result.data[0] : null;
}

export const createQuote = async (clientId: string, quote: Quote, userId: string, options: CreateOptions = {}) => {
  refuseShell(quote);
  const scope = await rowScope(userId);
  let clientQuery = dataApi
    .from('clients')
    .select('id')
    .eq('id', clientId)
    .eq(...scope);
  // A customer in the trash (#50) does not accept new quotes: they would be hidden orphans.
  if (knownServerFeatures()?.trash) clientQuery = clientQuery.is('deleted_at', null);
  const clientResult = await clientQuery.single();

  if (clientResult.error) throw dataApiError(clientResult);
  if (!clientResult.data) throw { status: 404, message: 'Client not found or not owned by the current user.' };

  const sanitizedQuote = sanitizeQuoteForDb(quote);

  const payload = {
    id: sanitizedQuote.id,
    client_id: clientId,
    user_id: userId,
    ...insertWorkspace(userId, scope),
    quote_data: sanitizedQuote
    // quote_number gestito dal trigger DB
  };
  
  const result = await dataApi.from('quotes').insert(payload).select('id, quote_number').single();
  // Reconcile by identity (id, owner, client) and content: the queued create is
  // the creation-time snapshot and is never coalesced with later edits, so an
  // earlier commit of this same operation stores exactly that payload. Keep the
  // server's quote_number: a replay must never cause a second numbering.
  if (result.error?.code === '23505') {
    const existing = await dataApi.from('quotes').select('id, quote_number, quote_data')
      .match({ id: quote.id, client_id: clientId, ...own(scope) }).single();
    if (!existing.error && existing.data?.id === quote.id) {
      if (!sameCreatedPayload(sanitizedQuote, existing.data.quote_data)) {
        if (!options.overwrite) throw createContentConflict(result);
        // Explicit overwrite: same id, owner and client; the number stays the
        // one the server assigned at the first commit (no second numbering).
        const updated = await dataApi.from('quotes').update({ quote_data: sanitizedQuote })
          .match({ id: quote.id, client_id: clientId, ...own(scope) }).select('id, quote_number').single();
        if (updated.error) throw dataApiError(updated);
        return { id: updated.data.id, quote_number: updated.data.quote_number ?? existing.data.quote_number };
      }
      return { id: existing.data.id, quote_number: existing.data.quote_number };
    }
    throwIfRemoteUncertain(existing);
  }
  if (result.error) throw dataApiError(result);
  return result.data;
};

export const updateQuote = async (quote: Quote, userId: string, options: WriteOptions = {}) => {
  const scope = await rowScope(userId);
  const sanitizedQuote = sanitizeQuoteForDb(quote);

  const payload = {
    quote_data: sanitizedQuote
  };
  const write = validRevision(options.expectedRevision) ? (a: () => Promise<any>, b: () => Promise<any>) => migratedOr(userId, a, b) : migratedIfKnown;
  return write(async () => {
    let query = dataApi.from('quotes').update(payload).match({ id: quote.id, ...own(scope) }).is('deleted_at', null);
    if (validRevision(options.expectedRevision)) query = query.eq('revision', options.expectedRevision);
    const result = await query.select();
    if (result.error) throw dataApiError(result);
    if (!result.data?.length) throw await zeroRows('quotes', quote.id, scope, options.expectedRevision);
    return result.data[0];
  }, async () => {
    const result = await dataApi.from('quotes').update(payload).match({ id: quote.id, ...own(scope) }).select().single();
    if (result.error) throw dataApiError(result);
    return result.data;
  });
};

/**
 * Current server copy of one quote, read just before replaying an edit (#30),
 * mapped with the same fallbacks as the archive so its revision can be compared
 * with the one this device last synchronised. null: the quote no longer exists.
 */
export const getQuoteForRevisionCheck = async (quoteId: string, userId: string, meta?: RevisionMeta): Promise<Record<string, unknown> | null> => {
  const row = await readForCheck<{ id: string; quote_data: unknown; created_at?: string | null }>('quotes', 'id, quote_data, created_at', quoteId, userId, meta);
  if (!row) return null;
  const data = (row.quote_data && typeof row.quote_data === 'object' ? row.quote_data : {}) as { id?: string; createdAt?: string; date?: string };
  return {
    ...data,
    id: data.id || row.id,
    createdAt: data.createdAt || row.created_at || undefined,
    date: data.date || (row.created_at ? new Date(row.created_at).toLocaleDateString('it-IT') : ''),
  };
};

/**
 * Revision-check read. With `meta` on the migrated schema it also returns the
 * server revision (the following write is conditioned on it, closing the
 * read-then-write race) and treats a row in the trash as gone.
 */
async function readForCheck<T>(table: 'clients' | 'quotes', columns: string, id: string, userId: string, meta?: RevisionMeta): Promise<T | null> {
  const scope = await rowScope(userId);
  const baseline = async () => {
    const result = await dataApi.from(table).select(columns).match({ id, ...own(scope) }).maybeSingle();
    if (result.error) throw dataApiError(result);
    return result.data as T | null;
  };
  if (!meta) return baseline();
  return migratedOr(userId, async () => {
    const result = await dataApi.from(table).select(`${columns}, revision, deleted_at`).match({ id, ...own(scope) }).maybeSingle();
    if (result.error) throw dataApiError(result);
    const row = result.data as (Record<string, unknown> & { revision?: unknown; deleted_at?: unknown }) | null;
    if (!row || row.deleted_at) return null;
    const { revision, deleted_at: _trash, ...rest } = row;
    if (validRevision(revision)) meta.revision = revision;
    return rest as T;
  }, baseline);
}

/** Current server copy of one customer for the revision check (#30), mapped like the archive. null: gone. */
export const getClientForRevisionCheck = async (clientId: string, userId: string, meta?: RevisionMeta): Promise<ClientInfo | null> => {
  const c = await readForCheck<Record<string, string | null>>('clients', 'id, name, address, city, zip, province, tax_id, email, phone, pdf_language', clientId, userId, meta);
  if (!c) return null;
  return {
    id: c.id, name: c.name || '', address: c.address || '', city: c.city || '', zip: c.zip || '', province: c.province || '',
    taxId: c.tax_id || '', email: c.email || '', phone: c.phone || '', pdfLanguage: (c.pdf_language || 'it') as ClientInfo['pdfLanguage'],
  } as ClientInfo;
};

export const deleteQuote = async (quoteId: string, userId: string, options: WriteOptions = {}) => {
  const scope = await rowScope(userId);
  return migratedOr(userId, () => trashRow('quotes', quoteId, scope, options), async () => {
    const result = await dataApi.from('quotes').delete().match({ id: quoteId, ...own(scope) }).select();
    if (result.error) throw dataApiError(result);
    return result.data && result.data.length > 0 ? result.data[0] : null;
  });
};

/**
 * Restore from the trash (#50). Idempotent: an already live row is confirmed.
 * A row that no longer exists (emptied or expired) is "not found" and stays
 * visible in the sync bar. Baseline schema: there is no server trash, so only
 * a deletion that never reached the server can be undone: the row must exist.
 */
async function restoreRow(table: 'clients' | 'quotes', id: string, userId: string) {
  const scope = await rowScope(userId);
  return migratedOr(userId, async () => {
    const result = await dataApi.from(table).update({ deleted_at: null }).match({ id, ...own(scope) }).not('deleted_at', 'is', null).select('id');
    if (result.error) throw dataApiError(result);
    if (result.data?.length) return result.data[0];
    if (!(await rowState(table, id, scope))) throw notFound();
    return null;
  }, async () => {
    const result = await dataApi.from(table).select('id').match({ id, ...own(scope) }).maybeSingle();
    if (result.error) throw dataApiError(result);
    if (!result.data) throw notFound();
    return null;
  });
}
export const restoreClient = (clientId: string, userId: string) => restoreRow('clients', clientId, userId);
export const restoreQuote = (quoteId: string, userId: string) => restoreRow('quotes', quoteId, userId);

/** Purge options: `force` deletes even a row restored elsewhere (explicit user choice after the conflict). */
export interface PurgeOptions { force?: boolean }

/**
 * Permanent deletion from the trash (#50). Only a row still in the trash is
 * deleted; one restored on another device meanwhile is a conflict, never
 * deleted silently. Quotes of a customer go with it (FK ON DELETE CASCADE).
 */
async function purgeRow(table: 'clients' | 'quotes', id: string, userId: string, options: PurgeOptions) {
  const scope = await rowScope(userId);
  requireOwner(userId);
  return migratedOr(userId, async () => {
    let query = dataApi.from(table).delete().match({ id, ...own(scope) });
    if (!options.force) query = query.not('deleted_at', 'is', null);
    const result = await query.select('id');
    if (result.error) throw dataApiError(result);
    if (result.data?.length) return result.data[0];
    if (await rowState(table, id, scope)) throw revisionConflict();
    return null;
  }, () => table === 'clients' ? hardDeleteClient(id, scope) : (async () => {
    const result = await dataApi.from('quotes').delete().match({ id, ...own(scope) }).select();
    if (result.error) throw dataApiError(result);
    return result.data?.[0] ?? null;
  })());
}
export const purgeClient = (clientId: string, userId: string, options: PurgeOptions = {}) => purgeRow('clients', clientId, userId, options);
export const purgeQuote = (quoteId: string, userId: string, options: PurgeOptions = {}) => purgeRow('quotes', quoteId, userId, options);

export { TRASH_RETENTION_DAYS };

/** Delete trash items past the retention (migrated schema only; no-op otherwise). */
export async function purgeExpiredTrash(userId: string, now = Date.now()) {
  const scope = await rowScope(userId);
  if (activeRole(userId) !== 'owner') return; // permanent deletion is the owner's (ADR 0011 §5)
  if (!(await getServerFeatures(userId)).trash) return;
  const cutoff = new Date(now - TRASH_RETENTION_DAYS * 86_400_000).toISOString();
  for (const table of ['quotes', 'clients'] as const) {
    const result = await dataApi.from(table).delete().eq(...scope).lt('deleted_at', cutoff);
    if (result.error && !isSchemaMissing(result.error)) throw dataApiError(result);
  }
}

export const getCompanySettings = async (userId: string, meta?: RevisionMeta): Promise<any> => {
  const scope = await rowScope(userId);
  if (meta) {
    const settings: { value: unknown } = await migratedOr(userId, async () => {
      const result = await dataApi.from('company_settings').select('settings, revision').eq(...scope).maybeSingle();
      if (result.error) throw dataApiError(result);
      const row = result.data as { settings?: unknown; revision?: unknown } | null;
      if (row && validRevision(row.revision)) meta.revision = row.revision;
      return { value: row?.settings || null };
    }, async (): Promise<{ value: unknown }> => ({ value: await getCompanySettings(userId) }));
    return settings.value as any;
  }
  const result = await dataApi
    .from('company_settings')
    .select('settings')
    .eq(...scope)
    .single();

  if (result.error && result.error.code !== 'PGRST116') throw dataApiError(result);
  return result.data?.settings || null;
};

export const upsertCompanySettings = async (userId: string, settings: any, options: WriteOptions = {}) => {
  const scope = await rowScope(userId);
  requireOwner(userId);
  // Another account's workspace: its settings row belongs to whoever created it
  // (primary key user_id), so it is only updated, never upserted as ours.
  const shared = Object.keys(insertWorkspace(userId, scope)).length > 0;
  if (validRevision(options.expectedRevision)) {
    const conditioned = await migratedOr(userId, async () => {
      const result = await dataApi.from('company_settings').update({ settings })
        .eq(...scope).eq('revision', options.expectedRevision).select();
      if (result.error) throw dataApiError(result);
      if (result.data?.length) return { row: result.data[0] };
      const current = await dataApi.from('company_settings').select('user_id').eq(...scope).maybeSingle();
      if (current.error) throw dataApiError(current);
      if (current.data) throw revisionConflict();
      return null; // no row any more: nothing to overwrite, insert below
    }, async () => null);
    if (conditioned) return conditioned.row;
  }
  if (shared) {
    const updated = await dataApi.from('company_settings').update({ settings }).eq(...scope).select();
    if (updated.error) throw dataApiError(updated);
    if (!updated.data?.length) throw notFound();
    return updated.data[0];
  }
  const payload = {
    user_id: userId,
    settings: settings
  };

  const result = await dataApi
    .from('company_settings')
    .upsert(payload, { onConflict: 'user_id' })
    .select()
    .single();

  if (result.error) throw dataApiError(result);
  return result.data;
};