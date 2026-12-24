// Photo sync (#61, ADR 0013 §5). The document is the source of truth: a photo
// is added to the quote as before (bytes in `blobs`), then this module uploads
// it and writes `attachmentId` on it once the server has confirmed the object.
// The same pass moves the photos taken before 0.0.4. Invariants:
//   - nothing local changes while the storage is not configured;
//   - `attachmentId` present means the server confirmed the file;
//   - local bytes are never deleted (the quote keeps its `blobRef`);
//   - the attachment id is derived from quote, photo and content, so a repeated
//     or interrupted run, or a second device, finds the same server row.

import type { Quote, ReferencePhoto, RenderingPhoto } from '../../../types';
import { listUploads, type UploadStatus } from '../localStore';
import { blobHash, scheduleSync, stageQuote, withOfflineTransaction } from '../offline';
import { inspectQuoteRecord, quoteSchemaVersionForWrite } from '../contracts/records';
import { quoteRevision } from '../../domain/quoteRevision';
import { checkPhotoFile, type FileOutcome } from '../../domain/photoCommands';
import type { PdfImageSources } from '../../domain/pdfImages';
import {
  discardUpload, enqueueAttachment, listAttachmentUploads, processUploads, readUploadData, type AttachmentUpload,
} from './queue';
import { getAttachmentUrl } from './urls';
import { isRevisionPdfUpload, linkRevisionPdf } from '../revisionPdf';
import {
  AttachmentError, callAttachmentsApi, dataUrlBytes, defaultDeps, MAX_IMAGE_SIDE, MAX_UPLOAD_BYTES, prepareFile,
  type AttachmentDeps, type PreparedFile,
} from './upload';

// ---- configuration probe -----------------------------------------------------

const PROBE_ID = '00000000-0000-0000-0000-000000000000';
const RECHECK_MS = 15 * 60_000;
const probes = new Map<string, { value: boolean; until: number }>();

/**
 * true = storage active, false = "non configurato", null = unknown (offline,
 * no session). Asks the URL of an attachment that cannot exist: no side effect.
 */
export async function storageConfigured(userId: string, deps: AttachmentDeps = defaultDeps, now = Date.now()): Promise<boolean | null> {
  const known = probes.get(userId);
  if (known && known.until > now) return known.value;
  let value: boolean;
  try {
    await callAttachmentsApi({ op: 'url', id: PROBE_ID }, deps);
    value = true;
  } catch (error) {
    const code = error instanceof AttachmentError ? error.code : '';
    if (code === 'NOT_FOUND') value = true;
    else if (code === 'NOT_CONFIGURED') value = false;
    else return null;
  }
  probes.set(userId, { value, until: now + RECHECK_MS });
  return value;
}

// ---- document <-> attachment -------------------------------------------------

/** Where a queued file belongs in its quote. `roomId` absent = rendering section. */
export interface PhotoTarget { quoteId: string; roomId?: string; photoId: string }
export interface PhotoLink extends PhotoTarget { attachmentId: string }
type PhotoUpload = AttachmentUpload & { photo?: PhotoTarget };
type StoredPhoto = (ReferencePhoto | RenderingPhoto) & { blobRef?: string; caption?: string; description?: string; name?: string };
interface QuoteRow { id: string; client_id: string; quote_data: Quote }

/** Deterministic id (a UUID) of one photo's file. */
export async function photoAttachmentId(target: PhotoTarget, contentHash: string): Promise<string> {
  const text = [target.quoteId, target.roomId ?? '', target.photoId, contentHash].join('\n');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const hex = Array.from(digest.subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function photosOf(quote: Quote): { photo: StoredPhoto; roomId?: string }[] {
  return [
    ...(quote.rooms ?? []).flatMap(room => (room.referencePhotos ?? []).map(photo => ({ photo: photo as StoredPhoto, roomId: room.id }))),
    ...(quote.renderingPhotos ?? []).map(photo => ({ photo: photo as StoredPhoto })),
  ].filter(entry => entry.photo && typeof entry.photo === 'object' && typeof entry.photo.id === 'string');
}

/**
 * The quote with `attachmentId` on one photo, stamped with the schema version it
 * now needs. Also for the open editor, on its own in-memory copy. Returns the
 * same object when there is nothing to change.
 */
export function applyPhotoLink<T extends Quote>(quote: T, link: PhotoLink): T {
  let changed = false;
  const set = <P extends { id: string; attachmentId?: string }>(photos: P[]) => photos.map(photo => {
    if (photo.id !== link.photoId || photo.attachmentId === link.attachmentId) return photo;
    changed = true;
    return { ...photo, attachmentId: link.attachmentId };
  });
  const next: T = link.roomId
    ? { ...quote, rooms: (quote.rooms ?? []).map(room => room.id === link.roomId && room.referencePhotos ? { ...room, referencePhotos: set(room.referencePhotos) } : room) }
    : { ...quote, ...(quote.renderingPhotos ? { renderingPhotos: set(quote.renderingPhotos) } : {}) };
  return changed ? { ...next, schemaVersion: quoteSchemaVersionForWrite(next) } : quote;
}

const readQuoteRows = (userId: string) => withOfflineTransaction(userId, ['quotes'], 'readonly', tx => {
  const out: { rows: QuoteRow[] } = { rows: [] };
  const read = tx.objectStore('quotes').getAll();
  read.onsuccess = () => { out.rows = read.result as QuoteRow[]; };
  return out;
}).then(out => out.rows.filter(row => row?.quote_data && !inspectQuoteRecord(row.quote_data)));

export interface PhotoSyncOptions {
  deps?: AttachmentDeps;
  now?: () => number;
  /**
   * True while an editor holds this quote: writing under it would raise a save
   * conflict, so the link is handed to `onBusyLink` (apply it with
   * `applyPhotoLink`) or written by a later pass.
   */
  isBusy?: (quoteId: string) => boolean;
  onBusyLink?: (link: PhotoLink) => void;
  /** After a quote was written locally. Default: schedule the data sync and reload screens. */
  onChanged?: (userId: string) => void;
}

const announceChange = (userId: string) => {
  scheduleSync(userId);
  window.dispatchEvent(new Event('myllo:records-changed'));
};

/** Files the server confirmed in this session whose quote could not be written yet. */
const confirmed = new Map<string, PhotoLink>();

async function linkPhoto(userId: string, link: PhotoLink, options: PhotoSyncOptions): Promise<boolean> {
  const key = `${userId}|${link.attachmentId}`;
  if (options.isBusy?.(link.quoteId)) {
    confirmed.set(key, link);
    options.onBusyLink?.(link);
    return false;
  }
  for (let attempt = 0; ; attempt++) {
    const row = (await readQuoteRows(userId)).find(item => item.id === link.quoteId);
    const next = row && applyPhotoLink(row.quote_data, link);
    if (!row || next === row.quote_data) { confirmed.delete(key); return false; }
    try {
      await stageQuote(row.client_id, next!, userId, quoteRevision(row.quote_data));
      confirmed.delete(key);
      (options.onChanged ?? announceChange)(userId);
      return true;
    } catch (error) {
      if (attempt >= 2 || (error as { code?: string }).code !== 'OFFLINE_QUOTE_CONFLICT') throw error;
    }
  }
}

// Existing photos are already compressed: send the same bytes (no quality loss,
// and the same hash on every device). Anything else is redrawn.
async function prepareStored(file: Blob, kind: Parameters<typeof prepareFile>[1], dataUrl: string): Promise<PreparedFile> {
  const mime = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(dataUrl)?.[1] as PreparedFile['mime'] | undefined;
  if (!mime) return prepareFile(file, kind);
  const bytes = dataUrlBytes(dataUrl);
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) return prepareFile(file, kind);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return { dataUrl, mime, bytes: bytes.length, sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') };
}

export interface PhotoSyncResult {
  /** 'unconfigured' and 'unavailable' change nothing on the device. */
  state: 'synced' | 'unconfigured' | 'unavailable';
  linked: number;
  /** Files still waiting in the upload queue. */
  remaining: number;
}

const running = new Map<string, Promise<PhotoSyncResult>>();

/** Upload every photo not yet on the server and link it. Resumable and idempotent. */
export function syncPhotos(userId: string, options: PhotoSyncOptions = {}): Promise<PhotoSyncResult> {
  let pass = running.get(userId);
  if (!pass) {
    pass = runSync(userId, options).finally(() => running.delete(userId));
    running.set(userId, pass);
  }
  return pass;
}

async function runSync(userId: string, options: PhotoSyncOptions): Promise<PhotoSyncResult> {
  const { deps = defaultDeps, now = Date.now } = options;
  const configured = await storageConfigured(userId, deps, now());
  if (!configured) return { state: configured === false ? 'unconfigured' : 'unavailable', linked: 0, remaining: (await listUploads(userId)).length };

  let linked = 0;
  const queued = new Map((await listAttachmentUploads(userId) as PhotoUpload[]).map(record => [record.id, record]));
  const wanted = new Set<string>();
  for (const row of await readQuoteRows(userId)) {
    const quote = row.quote_data;
    for (const { photo, roomId } of photosOf(quote)) {
      if (photo.attachmentId || (!photo.blobRef && !photo.dataUrl)) continue;
      const target: PhotoTarget = { quoteId: row.id, ...(roomId ? { roomId } : {}), photoId: photo.id };
      const hash = photo.blobRef ?? await blobHash(photo.dataUrl);
      const id = await photoAttachmentId(target, hash);
      wanted.add(id);
      const done = confirmed.get(`${userId}|${id}`);
      if (done) { if (await linkPhoto(userId, done, options)) linked++; continue; }
      if (queued.has(id)) continue;
      const dataUrl = photo.dataUrl || await readUploadData({ blobRef: hash }, userId);
      if (!dataUrl) continue; // metadata only: the bytes are on another device
      const kind = roomId ? 'reference' as const : 'rendering' as const;
      const request = {
        id, kind, quoteId: row.id, clientId: row.client_id, photo: target,
        visibility: photo.visibility ?? 'client' as const,
        caption: (photo.caption ?? photo.description ?? '').slice(0, 500),
      };
      try {
        await enqueueAttachment(request, new Blob([dataUrlBytes(dataUrl)]), userId, (file, k) => prepareStored(file, k, dataUrl));
      } catch { /* unreadable or too large: the photo stays on this device */ }
    }
  }
  // A photo removed from its quote before it was sent is not uploaded.
  for (const record of queued.values()) if (record.photo && !wanted.has(record.id)) await discardUpload(record.id, userId);

  await processUploads(userId, {
    deps, now,
    onUploaded: async record => {
      // #56: the PDF of a sent revision; a throw keeps it queued until the revision is on the server.
      if (isRevisionPdfUpload(record)) { await linkRevisionPdf(record); return; }
      const target = (record as PhotoUpload).photo;
      if (target && await linkPhoto(userId, { ...target, attachmentId: record.id }, options)) linked++;
    },
  });
  return { state: 'synced', linked, remaining: (await listUploads(userId)).length };
}

/**
 * Sync now, after local saves, when the network or the app comes back and every
 * minute. Use this instead of `startUploadQueue`, which cannot link photos.
 * Returns a stop function.
 */
export function startPhotoSync(userId: string, options: PhotoSyncOptions & { onResult?: (result: PhotoSyncResult) => void } = {}): () => void {
  let soon: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (navigator.onLine === false) return;
    void syncPhotos(userId, options).then(options.onResult).catch(() => {});
  };
  const later = () => { clearTimeout(soon); soon = setTimeout(run, 1_500); };
  const timer = setInterval(run, 60_000);
  window.addEventListener('myllo:queue', later);
  window.addEventListener('online', run);
  window.addEventListener('focus', run);
  run();
  return () => {
    clearInterval(timer); clearTimeout(soon);
    window.removeEventListener('myllo:queue', later);
    window.removeEventListener('online', run);
    window.removeEventListener('focus', run);
  };
}

/** Where the PDF reads photos that are not in memory (see `resolvePdfImages`). */
export const pdfImageSources = (userId: string, deps: AttachmentDeps = defaultDeps): PdfImageSources => ({
  readLocal: blobRef => readUploadData({ blobRef }, userId),
  getUrl: id => getAttachmentUrl(id, userId, deps),
  fetch: deps.fetch,
});

/** Status of the queued file of each photo id, for the uploader's labels. */
export async function photoUploadStates(userId: string, quoteId: string): Promise<Map<string, { status: UploadStatus; errorCode?: string; error?: string; uploadId: string }>> {
  const records = await listAttachmentUploads(userId) as PhotoUpload[];
  return new Map(records.filter(record => record.photo?.quoteId === quoteId).map(record =>
    [record.photo!.photoId, { status: record.status, errorCode: record.errorCode, error: record.errorMessage, uploadId: record.id }]));
}

// ---- new photos --------------------------------------------------------------

const nextTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const readAsDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/**
 * JPEG of at most 1600 px, decoded and encoded off the main thread where the
 * browser can (createImageBitmap + OffscreenCanvas), else the canvas path.
 */
export async function compressPhoto(file: Blob): Promise<string> {
  if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') return (await prepareFile(file, 'reference')).dataUrl;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext('2d');
    if (!context) return (await prepareFile(file, 'reference')).dataUrl;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await readAsDataUrl(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 }));
  } finally {
    bitmap.close();
  }
}

/**
 * Compress chosen files one at a time, yielding between them, and hand each to
 * the caller as it is ready. Outcomes feed `uploadSummary`.
 */
export async function preparePhotos(
  files: File[],
  onReady: (photo: { dataUrl: string; name: string }) => void,
  compress: (file: Blob) => Promise<string> = compressPhoto,
): Promise<FileOutcome[]> {
  const outcomes: FileOutcome[] = [];
  for (const file of files) {
    const check = checkPhotoFile(file);
    if (check !== 'ok') { outcomes.push({ name: file.name, result: check }); continue; }
    try {
      onReady({ dataUrl: await compress(file), name: file.name });
      outcomes.push({ name: file.name, result: 'added' });
    } catch {
      outcomes.push({ name: file.name, result: 'failed' });
    }
    await nextTask();
  }
  return outcomes;
}
