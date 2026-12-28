// Content revision of a quote (#30). The remote tables have no revision
// column yet (see docs/CONCURRENCY.md), so a revision is a deterministic
// fingerprint of the document as the archive would read it back. Two copies
// of the same document always produce the same fingerprint, wherever they
// come from: the editor's memory, IndexedDB (photo bytes externalised to
// blob references) or the server (photos reduced to id/name, schemaVersion
// added, jsonb key order). Photo bytes, the server-assigned number and the
// storage schema version are not part of the revision.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const PHOTO_BYTES = new Set(['dataUrl', 'blobRef']);

function stripPhotoBytes(photo: unknown): unknown {
  if (!photo || typeof photo !== 'object' || Array.isArray(photo)) return photo;
  return Object.fromEntries(Object.entries(photo).filter(([key]) => !PHOTO_BYTES.has(key)));
}

// db.sanitizeQuoteForDb drops the bytes of reference photos and an empty list: compare id, name and
// the #61 sync fields (absent on 0.0.3 documents, so their revision is unchanged) on every side.
const PHOTO_FIELDS = ['id', 'name', 'attachmentId', 'visibility', 'caption'] as const;
function projectRoom(room: unknown): unknown {
  if (!room || typeof room !== 'object' || Array.isArray(room)) return room;
  const photos = (room as { referencePhotos?: unknown }).referencePhotos;
  const reduced = Array.isArray(photos) && photos.length
    ? photos.map(photo => photo && typeof photo === 'object'
      ? Object.fromEntries(PHOTO_FIELDS.map(key => [key, (photo as Record<string, unknown>)[key]])) : photo)
    : undefined;
  return { ...room, referencePhotos: reduced };
}

/** The editable fields of a quote, with the defaults the archive mapping applies. */
export function quoteProjection(quote: unknown): Record<string, unknown> | null {
  if (!quote || typeof quote !== 'object' || Array.isArray(quote)) return null;
  const q = quote as Record<string, unknown>;
  return {
    id: q.id,
    // createdAt and date are set once at creation and never edited; the
    // archive fills them from the row's created_at when a legacy payload
    // lacks them, so they are left out to avoid false conflicts.
    type: q.type || 'INTERNI',
    rooms: (Array.isArray(q.rooms) ? q.rooms : []).map(projectRoom),
    discount: q.discount || 0,
    totalCost: q.totalCost || 0,
    subject: q.subject,
    customModules: Array.isArray(q.customModules) ? q.customModules : [],
    externalArea: q.externalArea,
    workItems: q.workItems,
    notes: q.notes,
    // Absent until a note is formatted: the hash of older documents is unchanged.
    notesHtml: q.notesHtml,
    renderingPhotos: Array.isArray(q.renderingPhotos) ? q.renderingPhotos.map(stripPhotoBytes) : q.renderingPhotos,
    showImages: q.showImages,
    pdfLanguage: q.pdfLanguage,
    // #59: a pricing change is an edit like any other (absent on 0.0.3 documents: hash unchanged).
    pricing: q.pricing,
    // #62: same rule for the work site.
    workSite: q.workSite,
    // Same rule for private customer / company.
    clientKind: q.clientKind,
  };
}

/** JSON with sorted keys; undefined members are dropped exactly as JSON/jsonb drop them. */
function canonical(value: unknown): Json | undefined {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    if (typeof value === 'bigint') return String(value);
    return value as Json;
  }
  if (Array.isArray(value)) return value.map(item => canonical(item) ?? null);
  const out: { [key: string]: Json } = {};
  for (const key of Object.keys(value).sort()) {
    const item = canonical((value as Record<string, unknown>)[key]);
    if (item !== undefined) out[key] = item;
  }
  return out;
}

function hash(text: string): string {
  // Two independent 32-bit FNV-1a style lanes: collisions are negligible for
  // telling apart versions of one document; this is not a security boundary.
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  return `r1-${text.length.toString(36)}-${h1.toString(36)}-${h2.toString(36)}`;
}

/** Revision of a quote; null for a value that is not a quote object. */
export function quoteRevision(quote: unknown): string | null {
  const projection = quoteProjection(quote);
  return projection ? hash(JSON.stringify(canonical(projection))) : null;
}

// Customer and company settings revisions (#30): same fingerprint scheme.
// A customer is compared on the columns the Data API stores, with the
// defaults the archive mapping applies; createdAt is fixed at creation.
const CLIENT_FIELDS = ['name', 'address', 'city', 'zip', 'province', 'taxId', 'email', 'phone'] as const;
export function clientRevision(client: unknown): string | null {
  if (!client || typeof client !== 'object' || Array.isArray(client)) return null;
  const c = client as Record<string, unknown>;
  const projection: Record<string, unknown> = { id: c.id, pdfLanguage: c.pdfLanguage || 'it' };
  for (const key of CLIENT_FIELDS) projection[key] = c[key] ?? '';
  return hash(JSON.stringify(canonical(projection)));
}

/** Company settings are stored as one JSON document; the schema version is re-stamped on write. */
export function settingsRevision(settings: unknown): string | null {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const { schemaVersion: _version, ...rest } = settings as Record<string, unknown>;
  return hash(JSON.stringify(canonical(rest)));
}

export type RevisionCheck = 'ok' | 'conflict' | 'missing';

/**
 * Generic form of checkRevision for any revision function. `next` null is a
 * deletion: a copy already gone is what the deletion wants ('ok').
 */
export function checkRevisionWith(revision: (value: unknown) => string | null, base: string | null | undefined,
  current: unknown, next: unknown, exists = true): RevisionCheck {
  if (typeof base !== 'string' || !base) return 'ok';
  if (!exists) return next === null ? 'ok' : 'missing';
  const actual = revision(current);
  if (actual === base) return 'ok';
  if (actual !== null && next !== null && actual === revision(next)) return 'ok';
  return 'conflict';
}

/**
 * Decision before writing `next` over a document that was based on `base`.
 * The write is safe if the current copy is still the base, or already equals
 * what is being written (an earlier attempt whose acknowledgement was lost).
 * Without a recorded base (legacy data) nothing can be proven: allow.
 */
export function checkRevision(base: string | null | undefined, current: unknown, next: unknown, exists = true): RevisionCheck {
  if (typeof base !== 'string' || !base) return 'ok';
  if (!exists) return 'missing';
  const actual = quoteRevision(current);
  if (actual === base) return 'ok';
  if (actual !== null && actual === quoteRevision(next)) return 'ok';
  return 'conflict';
}
