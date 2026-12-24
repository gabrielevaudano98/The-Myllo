import { dataApi } from '../integrations/neon/client';
import { Client, ClientInfo, Quote, QuoteType, UnreadableQuote } from '../../types';
import { getServerFeatures, inspectQuoteRecord, isSchemaMissing, purgeExpiredTrash, rowScope } from './db';
import { storedSchemaVersion, SUPPORTED_QUOTE_SCHEMA_VERSION } from './contracts/records';
import { insertWorkspace, refreshWorkspaces } from './workspace';
import { ARCHIVE_PAGE_SIZE, IncompleteArchiveError, readCompleteList, type ArchivePage, type CompleteArchive } from './archiveContract';
import { withOfflineTransaction, ARCHIVE_CHECKPOINT_ID } from './offline';
import { quoteRevision } from '../domain/quoteRevision';
import {
  QUOTE_INDEX_COLUMNS, entryFromRow, entryFromQuote, isQuoteShell, planIndexSync, shellFromEntry,
  type LocalArchiveState, type QuoteIndexEntry, type QuoteIndexServerRow,
} from '../domain/quoteIndex';

export * from './archiveContract';

type ClientRow = { id: string; [key: string]: any };
type QuoteRow = { id: string; client_id: string; quote_data: any; quote_number?: string | number | null; created_at?: string | null };

// Mirrors the mapping of db.getClientsWithQuotes, applied to paged rows.
export function mapArchiveRows(clientsData: ClientRow[], quotesData: QuoteRow[]): CompleteArchive {
  const quotesByClient: Record<string, Quote[]> = {};
  const unreadableByClient: Record<string, UnreadableQuote[]> = {};
  quotesData.forEach(q => {
    const clientId = q.client_id;
    const quoteData = q.quote_data;
    const problem = inspectQuoteRecord(quoteData);
    if (problem) {
      (unreadableByClient[clientId] ||= []).push({
        id: (quoteData && typeof quoteData === 'object' && typeof quoteData.id === 'string' && quoteData.id) || q.id,
        clientId,
        quoteNumber: q.quote_number == null ? undefined : String(q.quote_number),
        createdAt: q.created_at ?? undefined,
        ...problem,
        raw: quoteData,
      });
      return;
    }
    // Unknown fields (newer build) are kept so a later save writes them back (#27).
    const { schemaVersion: _version, ...unknownFields } = quoteData ?? {};
    const mapped: Quote = {
      ...unknownFields,
      ...storedSchemaVersion(quoteData),
      id: quoteData?.id || q.id,
      quoteNumber: q.quote_number == null ? undefined : String(q.quote_number),
      createdAt: quoteData?.createdAt || q.created_at || undefined,
      date: quoteData?.date || (q.created_at ? new Date(q.created_at).toLocaleDateString('it-IT') : ''),
      type: quoteData?.type || QuoteType.INTERNI,
      rooms: quoteData?.rooms || [],
      discount: quoteData?.discount || 0,
      totalCost: quoteData?.totalCost || 0,
      subject: quoteData?.subject,
      customModules: quoteData?.customModules || [],
      externalArea: quoteData?.externalArea,
      workItems: quoteData?.workItems,
      notes: quoteData?.notes,
      renderingPhotos: quoteData?.renderingPhotos,
      showImages: quoteData?.showImages,
      pdfLanguage: quoteData?.pdfLanguage,
    };
    (quotesByClient[clientId] ||= []).push(mapped);
  });
  const clients: Client[] = clientsData.map(c => ({
    info: {
      id: c.id,
      name: c.name || '',
      address: c.address || '',
      city: c.city || '',
      zip: c.zip || '',
      province: c.province || '',
      taxId: c.tax_id || '',
      email: c.email || '',
      phone: c.phone || '',
      pdfLanguage: c.pdf_language || 'it',
      createdAt: c.created_at ? new Date(c.created_at).toISOString() : new Date().toISOString(),
    } as ClientInfo,
    quotes: quotesByClient[c.id] || [],
    unreadableQuotes: unreadableByClient[c.id] || [],
  }));
  return { complete: true, clients, counts: { clients: clientsData.length, quotes: quotesData.length } };
}

/** Read every page of the account's archive or throw; never returns a partial list. */
export async function fetchCompleteArchive(userId: string, pageSize = ARCHIVE_PAGE_SIZE, local?: LocalArchiveState): Promise<CompleteArchive> {
  // #58a: with migration 0010 and the device state, read the index instead of every document.
  if (local && await quoteIndexAvailable(userId)) {
    try { return await fetchIndexedArchive(userId, local); }
    catch (error) {
      if (!isSchemaMissing(error)) throw error;
      // 0010 rolled back under a running build: full read from now on (rechecked later).
      indexProbe = { userId, value: false, at: Date.now() };
    }
  }
  const [scope, features] = await Promise.all([rowScope(userId), getServerFeatures(userId)]);
  // Migrated schema (#50): rows in the trash are not part of the archive.
  const trash = features.trash;
  const live = <Q extends { is: (column: string, value: null) => Q }>(query: Q) => trash ? query.is('deleted_at', null) : query;
  // Both lists at once (#58 C2); each is still read to its proven end.
  const [clients, quotes] = await Promise.all([readCompleteList<ClientRow>((from, to) => live(dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language', { count: 'exact' })
    .eq(...scope))
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize), readCompleteList<QuoteRow>((from, to) => live(dataApi
    .from('quotes')
    .select('id, client_id, quote_data, quote_number, created_at', { count: 'exact' })
    .eq(...scope))
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<QuoteRow>>, pageSize)]);
  // Another account's workspace: after the access is withdrawn the server
  // answers with empty lists, which must not replace the local copy (and its
  // unsent work) before the user has been warned.
  if (insertWorkspace(userId, scope).workspace_id) {
    const { memberships } = await refreshWorkspaces(userId);
    if (!memberships.some(m => m.workspaceId === scope[1])) throw new Error('WORKSPACE_ACCESS_LOST');
  }
  return mapArchiveRows(clients, quotes);
}

/** A customer in the server trash, with the quotes that went with it. */
export interface TrashedClient { info: ClientInfo; quotes: Quote[]; deletedAt: string }
/** A quote deleted on its own (its customer may be live or in the trash). */
export interface TrashedQuote { clientId: string; quote: Quote; deletedAt: string }
export interface ServerTrash { clients: TrashedClient[]; quotes: TrashedQuote[] }

/**
 * The account's trash on the server (#50), after deleting the items past the
 * retention. null when the schema has no trash (migration 0003 not applied).
 */
export async function fetchServerTrash(userId: string, pageSize = ARCHIVE_PAGE_SIZE): Promise<ServerTrash | null> {
  const scope = await rowScope(userId);
  if (!(await getServerFeatures(userId)).trash) return null;
  try {
    await purgeExpiredTrash(userId);
    const clientRows = await readCompleteList<ClientRow>((from, to) => dataApi
      .from('clients')
      .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language, deleted_at', { count: 'exact' })
      .eq(...scope).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize);
    const quoteRows = await readCompleteList<QuoteRow & { deleted_at: string; deleted_with_client?: boolean }>((from, to) => dataApi
      .from('quotes')
      .select('id, client_id, quote_data, quote_number, created_at, deleted_at, deleted_with_client', { count: 'exact' })
      .eq(...scope).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to) as PromiseLike<ArchivePage<QuoteRow & { deleted_at: string; deleted_with_client?: boolean }>>, pageSize);
    const withClient = quoteRows.filter(q => q.deleted_with_client && clientRows.some(c => c.id === q.client_id));
    const mapped = mapArchiveRows(clientRows, withClient);
    const deletedAt = new Map(clientRows.map(c => [c.id, String(c.deleted_at)]));
    const single = quoteRows.filter(q => !withClient.includes(q));
    const singleMapped = mapArchiveRows([...new Set(single.map(q => q.client_id))].map(id => ({ id })), single).clients.flatMap(c => c.quotes.map(quote => ({ clientId: c.info.id, quote })));
    const quoteDeletedAt = new Map(single.map(q => [q.id, String(q.deleted_at)]));
    return {
      clients: mapped.clients.map(c => ({ info: c.info, quotes: c.quotes, deletedAt: deletedAt.get(c.info.id)! })),
      quotes: singleMapped.map(({ clientId, quote }) => ({ clientId, quote, deletedAt: quoteDeletedAt.get(quote.id)! })),
    };
  } catch (error) {
    if (isSchemaMissing(error)) return null;
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Archive index (#58a, migration 0010). Lists read the index columns, never
// `quote_data`; documents are read only when needed (see planIndexSync) or
// when a quote is opened (readQuoteDetail). Without 0010 the full read above
// is used unchanged.
// ---------------------------------------------------------------------------

/** Index rows are small: larger pages (the completeness contract still proves the end). */
export const INDEX_PAGE_SIZE = 500;
/** Ids per detail request (URL length). */
export const DETAIL_BATCH = 50;
const INDEX_RECHECK_MS = 5 * 60_000;
let indexProbe: { userId: string; value: boolean; at: number } | null = null;

/** Forget the cached probe (tests; schema change). */
export function resetQuoteIndexProbe() { indexProbe = null; }

/** Whether the Data API serves the 0010 columns. A missing column means no; other failures are thrown. */
export async function quoteIndexAvailable(userId: string): Promise<boolean> {
  if (indexProbe && indexProbe.userId === userId && (indexProbe.value || Date.now() - indexProbe.at < INDEX_RECHECK_MS)) return indexProbe.value;
  // The two probes go out together (#58 C2); the column probe counts only on the migrated schema.
  const columns = (async () => {
    const scope = await rowScope(userId);
    return await (dataApi.from('quotes').select('id, gross_cents, updated_at, revision').eq(...scope).limit(1) as unknown as PromiseLike<{ error: unknown }>);
  })();
  columns.catch(() => undefined);
  if (!(await getServerFeatures(userId)).revision) return false;
  let result: { error: unknown };
  try { result = await columns; }
  catch (error) {
    if (error instanceof TypeError && /is not a function/.test(error.message)) return false;
    throw error;
  }
  if (result?.error) {
    if (!isSchemaMissing(result.error)) throw result.error;
    indexProbe = { userId, value: false, at: Date.now() };
    return false;
  }
  indexProbe = { userId, value: true, at: Date.now() };
  return true;
}

/** Every index row of the live archive (complete or thrown), without `quote_data`. */
export async function fetchQuoteIndexRows(userId: string, pageSize = INDEX_PAGE_SIZE): Promise<QuoteIndexEntry[]> {
  const scope = await rowScope(userId);
  const rows = await readCompleteList<QuoteIndexServerRow>((from, to) => dataApi
    .from('quotes')
    .select(QUOTE_INDEX_COLUMNS, { count: 'exact' })
    .eq(...scope)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<QuoteIndexServerRow>>, pageSize);
  return rows.map(row => entryFromRow(row));
}

type DetailRow = QuoteRow & { revision?: number | string | null; updated_at?: string | null; deleted_at?: string | null };
export interface QuoteDetail { clientId: string; quote: Quote | null; unreadable: UnreadableQuote | null; revision: number; updatedAt: string; createdAt?: string }

/** Full documents of the given live quotes, by id. Missing ids are simply absent from the result. */
export async function fetchQuoteDetails(userId: string, ids: readonly string[]): Promise<Map<string, QuoteDetail>> {
  const scope = await rowScope(userId);
  const out = new Map<string, QuoteDetail>();
  for (let i = 0; i < ids.length; i += DETAIL_BATCH) {
    const chunk = ids.slice(i, i + DETAIL_BATCH);
    const result = await (dataApi.from('quotes')
      .select('id, client_id, quote_data, quote_number, created_at, updated_at, revision')
      .eq(...scope).is('deleted_at', null).in('id', chunk) as unknown as PromiseLike<{ data: DetailRow[] | null; error: unknown }>);
    if (result.error) throw result.error;
    if (!Array.isArray(result.data)) throw new IncompleteArchiveError('page');
    for (const row of result.data) {
      const mapped = mapArchiveRows([{ id: row.client_id }], [row]).clients[0];
      const revision = Number(row.revision);
      out.set(row.id, {
        clientId: row.client_id,
        quote: mapped.quotes[0] ?? null,
        unreadable: mapped.unreadableQuotes?.[0] ?? null,
        revision: Number.isSafeInteger(revision) ? revision : 0,
        updatedAt: String(row.updated_at ?? row.created_at ?? ''),
        ...(row.created_at ? { createdAt: String(row.created_at) } : {}),
      });
    }
  }
  return out;
}

/** An archive read through the index: documents kept from the device, read, or left as shells. */
export interface IndexedArchive extends CompleteArchive {
  /** Index entries of every live quote (`detail` tells whether the document is stored). */
  readonly index: QuoteIndexEntry[];
  /** Ids whose stored local document is current: left untouched in IndexedDB. */
  readonly kept: ReadonlySet<string>;
}
export const isIndexedArchive = (archive: CompleteArchive): archive is IndexedArchive =>
  Array.isArray((archive as IndexedArchive).index) && (archive as IndexedArchive).kept instanceof Set;

/** What the device holds, for planIndexSync: stored documents, previous index entries, last refresh time. */
export async function readLocalArchiveState(userId: string, documents: readonly Client[]): Promise<LocalArchiveState> {
  const docs = new Map<string, Quote>();
  for (const c of documents) for (const q of c.quotes) if (!isQuoteShell(q) && q?.id) docs.set(q.id, q);
  const stored = await withOfflineTransaction(userId, ['quote_index', 'settings'], 'readonly', tx => {
    const out: { rows: QuoteIndexEntry[]; at: number | null } = { rows: [], at: null };
    const rows = tx.objectStore('quote_index').getAll();
    rows.onsuccess = () => { out.rows = rows.result as QuoteIndexEntry[]; };
    const checkpoint = tx.objectStore('settings').get(ARCHIVE_CHECKPOINT_ID);
    checkpoint.onsuccess = () => { out.at = typeof checkpoint.result?.at === 'number' ? checkpoint.result.at : null; };
    return out;
  });
  return { docs, index: new Map(stored.rows.map(row => [row.id, row])), checkpointAt: stored.at };
}

/** Local index entries (documents and shells) for the local archive view. */
export async function readLocalQuoteIndex(userId: string): Promise<QuoteIndexEntry[]> {
  const out = await withOfflineTransaction(userId, ['quote_index'], 'readonly', tx => {
    const result: { rows: QuoteIndexEntry[] } = { rows: [] };
    const read = tx.objectStore('quote_index').getAll();
    read.onsuccess = () => { result.rows = read.result as QuoteIndexEntry[]; };
    return result;
  });
  return out.rows;
}

async function readClientRows(userId: string, pageSize: number) {
  const scope = await rowScope(userId);
  return readCompleteList<ClientRow>((from, to) => dataApi
    .from('clients')
    .select('id, name, address, city, zip, province, tax_id, email, phone, created_at, pdf_language', { count: 'exact' })
    .eq(...scope).is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to) as PromiseLike<ArchivePage<ClientRow>>, pageSize);
}

/**
 * Complete archive through the index: one paged read of the customers, one of the index rows,
 * then only the documents the plan asks for. Throws (keeping the local copy) on any missing page,
 * or when a document vanished between the index and the detail read.
 */
export async function fetchIndexedArchive(userId: string, local: LocalArchiveState, pageSize = INDEX_PAGE_SIZE): Promise<IndexedArchive> {
  const scope = await rowScope(userId);
  // Customers, index rows and (in another account's workspace) the membership check at once (#58 C2).
  const shared = insertWorkspace(userId, scope).workspace_id;
  const [clientRows, entries, access] = await Promise.all([
    readClientRows(userId, pageSize),
    fetchQuoteIndexRows(userId, pageSize),
    shared ? refreshWorkspaces(userId) : null,
  ]);
  if (access && !access.memberships.some(m => m.workspaceId === scope[1])) throw new Error('WORKSPACE_ACCESS_LOST');
  const plan = planIndexSync(entries, local, SUPPORTED_QUOTE_SCHEMA_VERSION);
  const details = await fetchQuoteDetails(userId, plan.fetch);
  const base = mapArchiveRows(clientRows, []);
  const byClient = new Map(base.clients.map(c => [c.info.id, c]));
  const index: QuoteIndexEntry[] = [];
  for (const entry of entries) {
    const client = byClient.get(entry.clientId);
    if (!client) throw new IncompleteArchiveError('moved');
    if (plan.keep.has(entry.id)) {
      client.quotes.push(local.docs.get(entry.id)!);
      index.push({ ...entry, detail: true });
    } else if (plan.shell.has(entry.id)) {
      client.quotes.push(shellFromEntry(entry));
      index.push({ ...entry, detail: false });
    } else {
      const detail = details.get(entry.id);
      if (!detail || detail.clientId !== entry.clientId) throw new IncompleteArchiveError('moved');
      if (detail.unreadable) {
        (client.unreadableQuotes ||= []).push(detail.unreadable);
        index.push({ ...entry, revision: detail.revision, detail: false });
      } else if (detail.quote) {
        client.quotes.push(detail.quote);
        index.push({ ...entryFromQuote(entry.clientId, detail.quote, detail), ...(entry.quoteNumber ? { quoteNumber: entry.quoteNumber } : {}) });
      }
    }
  }
  return { complete: true, clients: base.clients, counts: { clients: clientRows.length, quotes: entries.length }, index, kept: plan.keep };
}

/** Read one document (opening a shell). null: not on the server any more (deleted, or in the trash). */
export async function readQuoteDetail(userId: string, quoteId: string): Promise<QuoteDetail | null> {
  return (await fetchQuoteDetails(userId, [quoteId])).get(quoteId) ?? null;
}

/**
 * Store a document read on opening, unless the device already has one (a local copy, possibly with
 * edits, always wins), and mark its index entry as stored. Returns whether it was stored.
 */
export async function cacheQuoteDetail(userId: string, detail: QuoteDetail & { quote: Quote }): Promise<boolean> {
  if (isQuoteShell(detail.quote)) throw new Error('QUOTE_SHELL_WRITE');
  const out = await withOfflineTransaction(userId, ['quotes', 'quote_index', 'clients'], 'readwrite', tx => {
    const result: { stored: boolean } = { stored: false };
    const quotes = tx.objectStore('quotes');
    const existing = quotes.get(detail.quote.id);
    existing.onsuccess = () => {
      const client = tx.objectStore('clients').get(detail.clientId);
      client.onsuccess = () => {
        // The customer was deleted on this device meanwhile: store nothing.
        if (existing.result || !client.result) return;
        const synced = quoteRevision(detail.quote);
        quotes.put({ id: detail.quote.id, client_id: detail.clientId, quote_data: detail.quote, ...(synced ? { synced } : {}) });
        tx.objectStore('quote_index').put(entryFromQuote(detail.clientId, detail.quote, detail));
        result.stored = true;
      };
    };
    return result;
  }, { records: true });
  return out.stored;
}
