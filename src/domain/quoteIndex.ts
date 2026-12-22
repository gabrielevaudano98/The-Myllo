// Archive index of quotes (#58, part a). Pure: no network, no IndexedDB.
//
// With migration 0010 the lists read light index rows (number, subject, total, dates) and not
// `quote_data`. Until 58b changes the list types, `Client.quotes` stays `Quote[]`: a quote known
// only from the index is a *shell*, a `Quote` with the list fields filled, empty content and the
// SHELL marker. A shell is never edited, saved, deleted or exported: the full document is read
// first (useQuoteDetail), and every write path refuses a shell (useClientData, db.ts).
//
// Totals: `grossCents` is the document's stored `totalCost` in cents (what the lists showed when
// they read the whole JSON), computed by the server trigger with the same rounding as `cents()`.
// `netCents` is null when a VAT rate applies (only the pricing domain can derive it).

import { QuoteType, type Client, type ClientInfo, type Quote } from '../../types';
import { cents, matchKey, quoteKey } from './quote';
import { customerMatches } from './customer';

/** Marker of a quote known only from the index. A string key: it survives copies, spreads and storage, and is refused on write. */
export const QUOTE_SHELL = '__mylloIndexShell';

export const isQuoteShell = (quote: unknown): boolean =>
  !!quote && typeof quote === 'object' && (quote as Record<string, unknown>)[QUOTE_SHELL] === true;

/** Error thrown when something tries to store a shell as a document. */
export const QUOTE_SHELL_WRITE = 'QUOTE_SHELL_WRITE';

/** Columns of the index read from the Data API (never `quote_data`). */
export const QUOTE_INDEX_COLUMNS = 'id, client_id, quote_number, created_at, updated_at, revision, subject, quote_date, doc_created_at, quote_type, schema_version, gross_cents, net_cents';

export interface QuoteIndexServerRow {
  id: string;
  client_id: string;
  quote_number?: string | number | null;
  created_at?: string | null;
  updated_at?: string | null;
  revision?: number | string | null;
  subject?: string | null;
  quote_date?: string | null;
  doc_created_at?: string | null;
  quote_type?: string | null;
  schema_version?: number | string | null;
  gross_cents?: number | string | null;
  net_cents?: number | string | null;
}

/** One entry of the local `quote_index` store (and of the server index). */
export interface QuoteIndexEntry {
  id: string;
  clientId: string;
  quoteNumber?: string;
  /** Row creation instant (server). */
  createdAt?: string;
  /** Server clock of the last write (ISO). */
  updatedAt: string;
  /** Server revision (0003) the entry describes. */
  revision: number;
  subject?: string;
  quoteDate?: string;
  docCreatedAt?: string;
  type?: string;
  schemaVersion: number;
  grossCents: number;
  netCents: number | null;
  /** The full document of this revision is stored on the device. */
  detail: boolean;
  [field: string]: unknown;
}

const int = (value: unknown, fallback: number) => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) ? n : fallback;
};
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : undefined;

/** Same values as the SQL function myllo_quote_index_fields (database/migrations/0010_quote_index.sql). */
export function indexFieldsOf(doc: unknown) {
  const d = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc as Record<string, unknown> : {};
  const version = typeof d.schemaVersion === 'number' && Number.isInteger(d.schemaVersion) && d.schemaVersion >= 0 && d.schemaVersion <= 999999
    ? d.schemaVersion : typeof d.schemaVersion === 'string' && /^[0-9]{1,6}$/.test(d.schemaVersion) ? Number(d.schemaVersion) : 1;
  const grossCents = typeof d.totalCost === 'number' ? cents(d.totalCost) : 0;
  const pricing = d.pricing && typeof d.pricing === 'object' && !Array.isArray(d.pricing) ? d.pricing as { vat?: { mode?: unknown } } : null;
  const mode = pricing?.vat?.mode;
  return {
    subject: text(d.subject, 500),
    quoteDate: text(d.date, 40),
    docCreatedAt: text(d.createdAt, 40),
    type: text(d.type, 40),
    schemaVersion: version,
    grossCents,
    netCents: !pricing || mode === 'esclusa' || mode === 'forfettario' ? grossCents : null,
  };
}

export function entryFromRow(row: QuoteIndexServerRow, detail = false): QuoteIndexEntry {
  const net = row.net_cents == null ? null : int(row.net_cents, 0);
  return {
    id: row.id,
    clientId: row.client_id,
    ...(row.quote_number == null ? {} : { quoteNumber: String(row.quote_number) }),
    ...(row.created_at ? { createdAt: String(row.created_at) } : {}),
    updatedAt: String(row.updated_at ?? row.created_at ?? ''),
    revision: int(row.revision, 0),
    ...(typeof row.subject === 'string' ? { subject: row.subject } : {}),
    ...(typeof row.quote_date === 'string' ? { quoteDate: row.quote_date } : {}),
    ...(typeof row.doc_created_at === 'string' ? { docCreatedAt: row.doc_created_at } : {}),
    ...(typeof row.quote_type === 'string' ? { type: row.quote_type } : {}),
    schemaVersion: int(row.schema_version, 1),
    grossCents: int(row.gross_cents, 0),
    netCents: net,
    detail,
  };
}

const QUOTE_TYPES = new Set<string>(Object.values(QuoteType));

/** List-only `Quote` from an index entry; same defaults as archiveSnapshot.mapArchiveRows. */
export function shellFromEntry(entry: QuoteIndexEntry): Quote {
  const shell: Quote & { [QUOTE_SHELL]: true } = {
    id: entry.id,
    quoteNumber: entry.quoteNumber,
    createdAt: entry.docCreatedAt || entry.createdAt || undefined,
    date: entry.quoteDate || (entry.createdAt ? new Date(entry.createdAt).toLocaleDateString('it-IT') : ''),
    type: entry.type && QUOTE_TYPES.has(entry.type) ? entry.type as QuoteType : QuoteType.INTERNI,
    rooms: [],
    discount: 0,
    totalCost: entry.grossCents / 100,
    subject: entry.subject,
    customModules: [],
    [QUOTE_SHELL]: true,
  };
  return shell;
}

/**
 * Whether a document of this version can be shown as a shell (a newer one is server-only, read-only).
 * `supported` is SUPPORTED_QUOTE_SCHEMA_VERSION (services/contracts/records), passed in by the caller.
 */
export const readableVersion = (entry: Pick<QuoteIndexEntry, 'schemaVersion'>, supported: number) => entry.schemaVersion <= supported;

export interface IndexSyncLimits {
  /** Most recently changed quotes kept as full documents on the device (offline work). */
  recent: number;
  /** Most details read in one refresh; the rest stays a shell until opened. */
  maxFetch: number;
  /** Clock margin for local copies older than the index (first index refresh after the upgrade). */
  skewMs: number;
}
export const INDEX_SYNC_LIMITS: IndexSyncLimits = Object.freeze({ recent: 200, maxFetch: 300, skewMs: 10 * 60_000 });

export interface LocalArchiveState {
  /** Full documents stored on the device, by id. */
  docs: ReadonlyMap<string, Quote>;
  /** Local `quote_index` entries of the previous refresh, by id. */
  index: ReadonlyMap<string, Pick<QuoteIndexEntry, 'revision' | 'detail'>>;
  /** Device time of the last complete archive refresh (null: never). */
  checkpointAt: number | null;
}

export interface IndexSyncPlan { keep: Set<string>; fetch: string[]; shell: Set<string> }

/**
 * Which documents a refresh reads. A local copy is kept only when it is known to be the server's
 * current revision; stale copies and the `recent` most recently changed quotes are read (at most
 * `maxFetch`, newest first); a document of a newer schema is always read (it is shown read-only
 * with its raw payload); everything else becomes a shell.
 */
export function planIndexSync(entries: readonly QuoteIndexEntry[], local: LocalArchiveState, supported: number, limits: IndexSyncLimits = INDEX_SYNC_LIMITS): IndexSyncPlan {
  const plan: IndexSyncPlan = { keep: new Set(), fetch: [], shell: new Set() };
  const ranked = [...entries].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || (a.id < b.id ? 1 : -1));
  const current = (e: QuoteIndexEntry) => {
    if (!local.docs.has(e.id)) return false;
    const known = local.index.get(e.id);
    if (known) return known.detail !== false && known.revision === e.revision && e.revision > 0;
    // Copy from a full refresh made before the index existed: current if the server row did not change since.
    return local.checkpointAt !== null && (Date.parse(e.updatedAt) || Infinity) < local.checkpointAt - limits.skewMs;
  };
  const forced: string[] = [];
  const wanted: string[] = [];
  ranked.forEach((entry, rank) => {
    if (!readableVersion(entry, supported)) forced.push(entry.id);
    else if (current(entry)) plan.keep.add(entry.id);
    else if (local.docs.has(entry.id) || rank < limits.recent) wanted.push(entry.id);
    else plan.shell.add(entry.id);
  });
  plan.fetch = [...forced, ...wanted.slice(0, Math.max(0, limits.maxFetch - forced.length))];
  for (const id of wanted.slice(Math.max(0, limits.maxFetch - forced.length))) plan.shell.add(id);
  return plan;
}

/** Index entry of a full document (local copy or detail read), for the local store. */
export function entryFromQuote(clientId: string, quote: Quote, server: { revision: number; updatedAt: string; createdAt?: string }): QuoteIndexEntry {
  const f = indexFieldsOf(quote);
  return {
    id: quote.id, clientId,
    ...(quote.quoteNumber ? { quoteNumber: quote.quoteNumber } : {}),
    ...(server.createdAt ? { createdAt: server.createdAt } : {}),
    updatedAt: server.updatedAt, revision: server.revision,
    ...(f.subject !== undefined ? { subject: f.subject } : {}),
    ...(f.quoteDate !== undefined ? { quoteDate: f.quoteDate } : {}),
    ...(f.docCreatedAt !== undefined ? { docCreatedAt: f.docCreatedAt } : {}),
    ...(f.type !== undefined ? { type: f.type } : {}),
    schemaVersion: f.schemaVersion, grossCents: f.grossCents, netCents: f.netCents, detail: true,
  };
}

/**
 * Local archive = full documents of the device + shells for the indexed quotes whose document is
 * not stored (`detail: false`), for customers present locally. An entry with `detail: true` and no
 * document was deleted on this device: it does not come back. Newer-schema documents are not shown
 * as shells (the server copy is read-only and comes with the next refresh).
 */
export function withIndexShells(clients: Client[], entries: readonly QuoteIndexEntry[], supported: number): Client[] {
  if (!entries.length) return clients;
  const present = new Set<string>();
  for (const c of clients) for (const q of c.quotes) present.add(q.id);
  const byClient = new Map<string, Quote[]>();
  for (const e of entries) {
    if (e.detail !== false || present.has(e.id) || !readableVersion(e, supported)) continue;
    const list = byClient.get(e.clientId) ?? [];
    list.push(shellFromEntry(e));
    byClient.set(e.clientId, list);
  }
  if (!byClient.size) return clients;
  return clients.map(c => byClient.has(c.info.id) ? { ...c, quotes: [...c.quotes, ...byClient.get(c.info.id)!] } : c);
}

export const countShells = (clients: readonly Client[]) => clients.reduce((n, c) => n + c.quotes.filter(isQuoteShell).length, 0);

/** Label shown beside search results computed without the server. */
export const DEVICE_ONLY_RESULTS = 'Risultati solo dal dispositivo';

export interface IndexSearchResult { client: Client; quote: Quote | null }

/**
 * Search over the local archive (documents and shells): customer name, city, phone, email and
 * address; quote number, subject and type. Works offline; `deviceOnly` asks the screen to say so.
 */
export function searchLocalArchive(clients: readonly Client[], query: string, online: boolean): { results: IndexSearchResult[]; deviceOnly: boolean; notice: string | null } {
  const term = matchKey(query);
  const results: IndexSearchResult[] = [];
  if (term) for (const client of clients) {
    const info: ClientInfo = client.info;
    const customer = customerMatches(info, query) || matchKey([info.address, info.zip, info.province].join(' ')).includes(term)
      || (term.replace(/\s+/g, '').length >= 3 && (info.phone || '').replace(/\s+/g, '').includes(term.replace(/\s+/g, '')));
    const quotes = client.quotes.filter(q => quoteKey(q).includes(term));
    if (customer && !quotes.length) results.push({ client, quote: null });
    for (const quote of quotes) results.push({ client, quote });
  }
  const deviceOnly = !online;
  return { results, deviceOnly, notice: deviceOnly ? DEVICE_ONLY_RESULTS : null };
}
