// What a sent revision records (#56, ADR 0012 §1). Pure: no storage, no network.
//
// - The snapshot is the document as it left, taken from the copy the user shared (also offline).
// - It never contains image bytes (R-12): `dataUrl` and the device-local `blobRef` are removed
//   everywhere; a rendering photo keeps its content hash as `sha256` when the device knows it.
//   The server strips the same keys again (public.myllo_strip_bytes) and caps the size at 512 KB.
// - Reference photos are reduced exactly like db.sanitizeQuoteForDb, so a snapshot of an unchanged
//   document compares equal to the server working copy (public.myllo_quote_content → `diverged`).
// - Totals are computed from the snapshot itself with the shared money domain, never from the
//   working copy (integer cents).
import type { ClientInfo, CompanySettings, Quote } from '../../types.ts';
import { cents, totals as quoteTotals } from './quote.ts';
import { validUntilFrom } from './quoteLifecycle.ts';
import { withoutInternalSiteNotes } from './workSite.ts';

export type SendChannel = 'email' | 'whatsapp' | 'link' | 'pdf' | 'manual';
export const SEND_CHANNELS: readonly SendChannel[] = Object.freeze(['email', 'whatsapp', 'link', 'pdf', 'manual']);

/** Same limit as the quote_revisions_snapshot_size constraint. */
export const MAX_SNAPSHOT_BYTES = 512 * 1024;
/** Identifies the code that produced the document (renderer of the PDF regenerated from the snapshot). */
export const RENDERER_ID = 'myllo-pdf-1';

const BYTE_KEYS = new Set(['dataUrl', 'blobRef']);
const SHA256 = /^[0-9a-f]{64}$/;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Deep copy as JSON would store it, without byte keys (undefined dropped, non-finite numbers → null). */
export function stripBytes(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(item => (item === undefined || typeof item === 'function') ? null : stripBytes(item));
  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (BYTE_KEYS.has(key) || item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      out[key] = stripBytes(item);
    }
    return out;
  }
  return null;
}

function photoRef(photo: unknown): unknown {
  if (!photo || typeof photo !== 'object' || Array.isArray(photo)) return photo;
  const { blobRef, sha256 } = photo as { blobRef?: unknown; sha256?: unknown };
  const hash = typeof sha256 === 'string' && SHA256.test(sha256) ? sha256 : typeof blobRef === 'string' && SHA256.test(blobRef) ? blobRef : undefined;
  return { ...(photo as object), ...(hash ? { sha256: hash } : {}) };
}

/** The quote as sent: sanitized like the server copy, rendering photos as references. */
export function quoteSnapshot(quote: Quote): Record<string, Json> {
  const rooms = (quote.rooms || []).map(room => {
    const photos = (room.referencePhotos || []).map(photo => photo && typeof photo === 'object' ? { ...photo, id: photo.id, name: photo.name } : photo);
    return { ...room, referencePhotos: photos.length > 0 ? photos : undefined };
  });
  const renderingPhotos = Array.isArray(quote.renderingPhotos) ? quote.renderingPhotos.map(photoRef) : quote.renderingPhotos;
  // #62: the work site notes are internal unless marked for the document.
  const workSite = withoutInternalSiteNotes(quote.workSite);
  return stripBytes({ ...quote, rooms, renderingPhotos, workSite }) as Record<string, Json>;
}

/** Company data as printed; the logo keeps its format, never its bytes; saved templates are not part of a document. */
export function companySnapshot(company: CompanySettings | null | undefined): Record<string, Json> {
  if (!company) return {};
  const { savedModules: _templates, logo, ...rest } = company;
  const logoRef = logo && typeof logo === 'object' ? { mime: logo.mime, width: logo.width, height: logo.height } : logo === null ? null : undefined;
  return stripBytes({ ...rest, ...(logoRef !== undefined ? { logo: logoRef } : {}) }) as Record<string, Json>;
}

export function clientSnapshot(client: ClientInfo | null | undefined): Record<string, Json> {
  return client ? stripBytes(client) as Record<string, Json> : {};
}

/** Integer cents. `vat`/`gross` stay null until the document declares VAT (#59, pricing domain of P1-D). */
export interface RevisionTotals {
  subtotal: number;
  discount: number;
  net: number;
  vat: number | null;
  gross: number | null;
  [key: string]: number | null;
}

export function snapshotTotals(snapshot: Quote, vat?: { vatCents: number; grossCents: number } | null): RevisionTotals {
  const computed = quoteTotals(snapshot);
  const net = cents(computed.totalCost);
  const valid = vat && Number.isSafeInteger(vat.vatCents) && Number.isSafeInteger(vat.grossCents);
  return {
    subtotal: cents(computed.subtotal),
    discount: cents(computed.discount),
    net,
    vat: valid ? vat!.vatCents : null,
    gross: valid ? vat!.grossCents : null,
  };
}

/** Identifier printed on the PDF: the server number, or the provisional code pdfService prints before the first sync. */
export function printedRef(quote: Pick<Quote, 'id' | 'quoteNumber'>): { printedRef: string; numberPending: boolean } {
  const number = quote.quoteNumber ? String(quote.quoteNumber) : '';
  if (number) return { printedRef: number.slice(0, 64), numberPending: false };
  return { printedRef: (quote.id || '').substring(0, 6).toUpperCase() || '—', numberPending: true };
}

/** Byte length of the snapshots as the server measures them (UTF-8 of the JSON text). */
export function snapshotBytes(...parts: unknown[]): number {
  return parts.reduce<number>((sum, part) => sum + new TextEncoder().encode(JSON.stringify(part ?? {})).length, 0);
}

export class RevisionSnapshotError extends Error {
  constructor(readonly code: 'REVISION_SNAPSHOT_TOO_LARGE' | 'REVISION_INVALID', message: string) {
    super(message);
    this.name = 'RevisionSnapshotError';
  }
}

export interface RevisionInput {
  /** uuid generated on the device: the idempotency key of the registration. */
  id: string;
  quote: Quote;
  client: ClientInfo | null;
  company: CompanySettings | null;
  channel: SendChannel;
  /** When the document left the device (ISO). */
  sentAt: string;
  validityDays?: number;
  renderer?: string;
  vat?: { vatCents: number; grossCents: number } | null;
  pdf?: { objectKey: string; sha256: string } | null;
}

/** Payload of the outbox operation `finalizeQuote` (and of public.myllo_record_revision). */
export interface RevisionPayload {
  id: string;
  quoteId: string;
  channel: SendChannel;
  sentAt: string;
  printedRef: string;
  numberPending: boolean;
  validUntil: string;
  renderer: string;
  quoteSnapshot: Record<string, Json>;
  clientSnapshot: Record<string, Json>;
  companySnapshot: Record<string, Json>;
  totals: RevisionTotals;
  pdfObjectKey?: string;
  pdfSha256?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function buildRevision(input: RevisionInput): RevisionPayload {
  if (!isUuid(input.id) || !input.quote?.id || !SEND_CHANNELS.includes(input.channel) || Number.isNaN(Date.parse(input.sentAt))) {
    throw new RevisionSnapshotError('REVISION_INVALID', 'Dati della revisione non validi');
  }
  const snapshot = quoteSnapshot(input.quote);
  const client = clientSnapshot(input.client);
  const company = companySnapshot(input.company);
  if (snapshotBytes(snapshot, client, company) >= MAX_SNAPSHOT_BYTES) {
    throw new RevisionSnapshotError('REVISION_SNAPSHOT_TOO_LARGE', 'Il preventivo è troppo grande per essere registrato come revisione');
  }
  const ref = printedRef(input.quote);
  const pdf = input.pdf && SHA256.test(input.pdf.sha256) && input.pdf.objectKey ? input.pdf : null;
  return {
    id: input.id.toLowerCase(),
    quoteId: input.quote.id,
    channel: input.channel,
    sentAt: new Date(input.sentAt).toISOString(),
    ...ref,
    validUntil: validUntilFrom(input.sentAt, input.validityDays ?? input.quote.pricing?.validityDays),
    renderer: (input.renderer || RENDERER_ID).slice(0, 64),
    quoteSnapshot: snapshot,
    clientSnapshot: client,
    companySnapshot: company,
    // Totals from the snapshot, not from the working copy.
    totals: snapshotTotals(snapshot as unknown as Quote, input.vat),
    ...(pdf ? { pdfObjectKey: pdf.objectKey, pdfSha256: pdf.sha256 } : {}),
  };
}

function canonical(value: Json): Json {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const key of Object.keys(value).sort()) {
      const item = value[key];
      if (item !== null) out[key] = canonical(item);
    }
    return out;
  }
  return value;
}

/**
 * Comparable content of a quote, same rules as public.myllo_quote_content: no bytes, no hashes,
 * no number, no storage schema version, no nulls. Two copies of the same document give the same key.
 */
export function quoteContentKey(quote: unknown): string {
  const strip = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(strip);
    if (value && typeof value === 'object') {
      const out: { [key: string]: Json } = {};
      for (const [key, item] of Object.entries(value)) if (key !== 'sha256') out[key] = strip(item);
      return out;
    }
    return value;
  };
  const doc = strip(stripBytes(quote));
  if (doc && typeof doc === 'object' && !Array.isArray(doc)) { delete doc.schemaVersion; delete doc.quoteNumber; }
  return JSON.stringify(canonical(doc));
}

/** «Modifiche non inviate»: the working copy differs from what was last sent. */
export function hasUnsentChanges(lastSent: unknown, working: Quote | null | undefined): boolean {
  if (!lastSent || !working) return false;
  return quoteContentKey(lastSent) !== quoteContentKey(quoteSnapshot(working));
}
