import { QuoteType, type Client, type ClientInfo, type Quote, type UnreadableQuote } from '../../../types.ts';
import { isFiniteNumber, isNonEmptyString, isPlainObject, optional, type PlainObject } from './guards.ts';

// Runtime contracts for everything read from outside the running code: rows
// from the Neon Data API, JSON payloads (quote_data, settings) and IndexedDB
// records (#37, ADR 0009). Rules shared by every parser:
//   - old/incomplete payloads are tolerated (missing optional fields get the
//     same defaults the app always used);
//   - a payload that is not understood (future version, wrong shape) is never
//     coerced, edited or dropped: it is returned untouched with a reason, so
//     the caller keeps it read-only (#27);
//   - parsers never throw on data and never mutate their input.

/**
 * Newest quote_data version this build reads and writes. Version 2 (#59, ADR 0012 §6) marks documents
 * whose economic meaning a 0.0.3 build would get wrong; they open read-only there.
 */
export const SUPPORTED_QUOTE_SCHEMA_VERSION = 2;

const NEW_BILLINGS: readonly unknown[] = ['per_m', 'per_piece'];
const usesV2Row = (row: unknown, billingKey: 'billing' | 'type') =>
  isPlainObject(row) && (typeof row.optional === 'boolean' || NEW_BILLINGS.includes(row[billingKey]));

/**
 * Version a quote must be stored with, computed per document (#59):
 * - 1 for everything a 0.0.3 build prices the same way (all 0.0.3 documents);
 * - 2 as soon as the document has `pricing` (VAT, discount %, «arrotonda a», deposit, validity),
 *   a row with an `optional` flag or a `per_m` / `per_piece` unit, or a photo with `attachmentId` /
 *   `visibility` (#61).
 * The checks look at the presence of the keys, not their values (`optional: false` counts), so a
 * document never steps back to 1 when an option is switched off again: the editor keeps the keys.
 * Switching a unit back to m²/a corpo/ore is the only way back to 1, and that document then prices
 * identically in a 0.0.3 build.
 */
// #61: a 0.0.3 build would print an internal photo, or lose a photo whose bytes left quote_data.
const usesV2Photos = (photos: unknown) => Array.isArray(photos)
  && photos.some(photo => isPlainObject(photo) && (photo.attachmentId !== undefined || photo.visibility !== undefined));

export function requiredQuoteSchemaVersion(quote: unknown): 1 | 2 {
  if (!isPlainObject(quote)) return 1;
  if (usesV2Photos(quote.renderingPhotos)) return 2;
  if (Array.isArray(quote.rooms) && quote.rooms.some(room => isPlainObject(room) && usesV2Photos(room.referencePhotos))) return 2;
  if (quote.pricing !== undefined && quote.pricing !== null) return 2;
  if (Array.isArray(quote.workItems) && quote.workItems.some(item => usesV2Row(item, 'billing'))) return 2;
  if (Array.isArray(quote.rooms) && quote.rooms.some(room => isPlainObject(room) && Array.isArray(room.extras)
    && room.extras.some(extra => usesV2Row(extra, 'type')))) return 2;
  return 1;
}

/**
 * Stored version carried in memory only when above 1 (ADR 0012 §6): a write never lowers it, or the
 * 0005 guard refuses the update (MY426) and the edit stays blocked. 0.0.3 documents carry nothing.
 */
export function storedSchemaVersion(quoteData: unknown): { schemaVersion?: number } {
  const v = isPlainObject(quoteData) ? quoteData.schemaVersion : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v > 1 ? { schemaVersion: v } : {};
}

/** Version to store: the one the features need, never below the one already stored. */
export function quoteSchemaVersionForWrite(quote: unknown): number {
  const stored = storedSchemaVersion(quote).schemaVersion ?? 1;
  return Math.max(stored, requiredQuoteSchemaVersion(quote));
}
export const SUPPORTED_SETTINGS_SCHEMA_VERSION = 1;

export type RecordProblem = Pick<UnreadableQuote, 'reason' | 'detail'>;

/** Row-level guard used by the archive contract: every remote row needs a stable id. */
export const hasRecordId = (row: unknown): row is { id: string } => isPlainObject(row) && isNonEmptyString(row.id);

/** Per-record check of a stored quote payload: null when readable, otherwise why it must stay read-only. */
export function inspectQuoteRecord(quoteData: unknown): RecordProblem | null {
  if (!isPlainObject(quoteData)) return { reason: 'invalid-shape', detail: 'quote_data non è un oggetto' };
  const d = quoteData;
  const v = d.schemaVersion;
  if (v !== undefined && !isFiniteNumber(v)) return { reason: 'invalid-shape', detail: 'versione documento non valida' };
  if (typeof v === 'number' && v > SUPPORTED_QUOTE_SCHEMA_VERSION) {
    return { reason: 'future-version', detail: `versione documento ${v} non supportata (massimo ${SUPPORTED_QUOTE_SCHEMA_VERSION})` };
  }
  if (d.rooms !== undefined && !Array.isArray(d.rooms)) return { reason: 'invalid-shape', detail: 'rooms non è un elenco' };
  if (d.customModules !== undefined && !Array.isArray(d.customModules)) return { reason: 'invalid-shape', detail: 'customModules non è un elenco' };
  if (d.pricing !== undefined && d.pricing !== null && !(isPlainObject(d.pricing) && isPlainObject(d.pricing.vat))) {
    return { reason: 'invalid-shape', detail: 'pricing non valido' };
  }
  for (const k of ['discount', 'totalCost'] as const) {
    if (d[k] !== undefined && !isFiniteNumber(d[k])) return { reason: 'invalid-shape', detail: `${k} non è un numero` };
  }
  return null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export type ClientRowResult =
  | { ok: true; info: ClientInfo }
  | { ok: false; reason: 'invalid-shape'; detail: string; raw: unknown };

/** A `clients` row. Old rows may lack any column except id: defaults mirror the historical mapping. */
export function parseClientRow(row: unknown, now: () => string = () => new Date().toISOString()): ClientRowResult {
  if (!hasRecordId(row)) return { ok: false, reason: 'invalid-shape', detail: 'cliente senza id', raw: row };
  const c = row as PlainObject & { id: string };
  const created = c.created_at ? new Date(c.created_at as string | number) : null;
  return {
    ok: true,
    info: {
      id: c.id,
      name: str(c.name),
      address: str(c.address),
      city: str(c.city),
      zip: str(c.zip),
      province: str(c.province),
      taxId: str(c.tax_id),
      email: str(c.email),
      phone: str(c.phone),
      pdfLanguage: (c.pdf_language as ClientInfo['pdfLanguage']) || 'it',
      createdAt: created && !Number.isNaN(created.getTime()) ? created.toISOString() : now(),
    } as ClientInfo,
  };
}

export type QuoteRowResult =
  | { kind: 'quote'; clientId: string; quote: Quote }
  | { kind: 'unreadable'; clientId: string; quote: UnreadableQuote }
  | { kind: 'orphan'; raw: unknown };

/**
 * A `quotes` row ({ id, client_id, quote_data, quote_number?, created_at? }); the IndexedDB record
 * has the same shape. Unreadable payloads are returned untouched in `raw`, never mapped to a draft.
 */
export function parseQuoteRow(row: unknown): QuoteRowResult {
  if (!isPlainObject(row) || !isNonEmptyString(row.client_id)) return { kind: 'orphan', raw: row };
  const q = row;
  const clientId = q.client_id as string;
  const quoteData = q.quote_data;
  const rowId = typeof q.id === 'string' ? q.id : '';
  const quoteNumber = q.quote_number == null ? undefined : String(q.quote_number);
  const createdAt = typeof q.created_at === 'string' ? q.created_at : undefined;
  const problem = inspectQuoteRecord(quoteData);
  const innerId = isPlainObject(quoteData) && isNonEmptyString(quoteData.id) ? quoteData.id : '';
  // No identity at all: it cannot be shown or updated safely, so it is returned as an orphan (kept, not dropped).
  if (!innerId && !rowId) return { kind: 'orphan', raw: row };
  if (problem) {
    return { kind: 'unreadable', clientId, quote: { id: innerId || rowId, clientId, quoteNumber, createdAt, ...problem, raw: quoteData } };
  }
  const d = quoteData as PlainObject;
  const stored = (key: string) => d[key] as never;
  // Unknown fields (newer build) are kept so a later save writes them back (#27).
  const { schemaVersion: _version, ...unknownFields } = d;
  const quote: Quote = {
    ...(unknownFields as Partial<Quote>),
    ...storedSchemaVersion(quoteData),
    id: innerId || rowId,
    quoteNumber,
    createdAt: (d.createdAt as string) || createdAt || undefined,
    date: (d.date as string) || (createdAt ? new Date(createdAt).toLocaleDateString('it-IT') : ''),
    type: (d.type as QuoteType) || QuoteType.INTERNI,
    rooms: (d.rooms as Quote['rooms']) || [],
    discount: (d.discount as number) || 0,
    totalCost: (d.totalCost as number) || 0,
    subject: stored('subject'),
    customModules: (d.customModules as Quote['customModules']) || [],
    externalArea: stored('externalArea'),
    workItems: stored('workItems'),
    notes: stored('notes'),
    renderingPhotos: stored('renderingPhotos'),
    showImages: stored('showImages'),
    pdfLanguage: stored('pdfLanguage'),
  };
  return { kind: 'quote', clientId, quote };
}

export interface MappedArchive { clients: Client[]; invalidClients: unknown[]; orphanQuotes: unknown[] }

/** Joins client rows and quote rows into the in-memory model. Nothing is silently dropped: odd rows are returned. */
export function mapClientRows(clientRows: readonly unknown[] | null | undefined, quoteRows: readonly unknown[] | null | undefined): MappedArchive {
  const quotes: Record<string, Quote[]> = {};
  const unreadable: Record<string, UnreadableQuote[]> = {};
  const orphanQuotes: unknown[] = [];
  for (const row of quoteRows ?? []) {
    const parsed = parseQuoteRow(row);
    if (parsed.kind === 'orphan') orphanQuotes.push(parsed.raw);
    else if (parsed.kind === 'quote') (quotes[parsed.clientId] ||= []).push(parsed.quote);
    else (unreadable[parsed.clientId] ||= []).push(parsed.quote);
  }
  const clients: Client[] = [];
  const invalidClients: unknown[] = [];
  for (const row of clientRows ?? []) {
    const parsed = parseClientRow(row);
    if (!parsed.ok) { invalidClients.push(parsed.raw); continue; }
    clients.push({ info: parsed.info, quotes: quotes[parsed.info.id] || [], unreadableQuotes: unreadable[parsed.info.id] || [] });
  }
  // Quotes whose client is missing or invalid are returned too, never silently dropped.
  const known = new Set(clients.map(c => c.info.id));
  for (const [clientId, list] of Object.entries(quotes)) if (!known.has(clientId)) orphanQuotes.push(...list);
  for (const [clientId, list] of Object.entries(unreadable)) if (!known.has(clientId)) orphanQuotes.push(...list);
  return { clients, invalidClients, orphanQuotes };
}

export type SettingsCheck =
  | { status: 'absent'; value: null }
  | { status: 'ok'; value: PlainObject }
  | { status: 'future-version' | 'invalid-shape'; value: unknown; detail: string };

const SETTINGS_STRINGS = ['name', 'address', 'city', 'vat', 'cf', 'email', 'phone', 'website', 'disclaimer', 'bankInfo'];

/** `company_settings.settings` JSON (or the IndexedDB `main` record's `data`). The value is always the original object. */
export function checkCompanySettings(value: unknown): SettingsCheck {
  if (value === undefined || value === null) return { status: 'absent', value: null };
  if (!isPlainObject(value)) return { status: 'invalid-shape', value, detail: 'impostazioni non sono un oggetto' };
  const v = value.schemaVersion;
  if (v !== undefined && !isFiniteNumber(v)) return { status: 'invalid-shape', value, detail: 'versione impostazioni non valida' };
  if (typeof v === 'number' && v > SUPPORTED_SETTINGS_SCHEMA_VERSION) {
    return { status: 'future-version', value, detail: `versione impostazioni ${v} non supportata (massimo ${SUPPORTED_SETTINGS_SCHEMA_VERSION})` };
  }
  for (const key of SETTINGS_STRINGS) {
    if (!optional(value[key], x => typeof x === 'string')) return { status: 'invalid-shape', value, detail: `${key} non è un testo` };
  }
  if (!optional(value.savedModules, Array.isArray)) return { status: 'invalid-shape', value, detail: 'savedModules non è un elenco' };
  return { status: 'ok', value };
}

/** Only a payload this version fully understands may be overwritten by a save. */
export const isSettingsWritable = (check: SettingsCheck): boolean => check.status === 'ok' || check.status === 'absent';

export const KNOWN_QUEUE_TYPES = [
  'createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings',
  // #50: recoverable trash (older builds quarantine these and keep them).
  'restoreClient', 'restoreQuote', 'purgeClient', 'purgeQuote',
] as const;
export type QueueOperationType = typeof KNOWN_QUEUE_TYPES[number];

export type QueueEntryCheck =
  | { status: 'ok'; type: QueueOperationType }
  | { status: 'unsupported' | 'invalid-shape'; detail: string };

/** An IndexedDB outbox record: unknown types (written by a newer build) must be kept, not replayed or deleted. */
export function checkQueueEntry(entry: unknown): QueueEntryCheck {
  if (!isPlainObject(entry) || !isPlainObject(entry.payload)) return { status: 'invalid-shape', detail: 'voce di coda senza payload' };
  if (typeof entry.type !== 'string') return { status: 'invalid-shape', detail: 'voce di coda senza tipo' };
  if (!(KNOWN_QUEUE_TYPES as readonly string[]).includes(entry.type)) return { status: 'unsupported', detail: `operazione ${entry.type} sconosciuta` };
  return { status: 'ok', type: entry.type as QueueOperationType };
}
