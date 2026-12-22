// Upload queue on the IndexedDB `uploads` store (P0-B), separate from the data
// outbox. Bytes stay in `blobs` until the server has confirmed the object, so a
// lost network, a closed tab or a server without storage never loses a photo.
// "Resume" uploads the whole object again (at most 10 MB, no multipart).

import { finishUpload, listUploads, stageUpload, updateUpload, type UploadRecord } from '../localStore';
import { withOfflineTransaction } from '../offline';
import { backoffDelay } from '../../domain/syncRetry';
import { AttachmentError, defaultDeps, prepareFile, uploadFile, type AttachmentDeps, type PreparedFile, type UploadRequest } from './upload';

export interface AttachmentUpload extends UploadRecord, Omit<UploadRequest, 'id'> {
  mime: PreparedFile['mime'];
  bytes: number;
  sha256: string;
  width?: number;
  height?: number;
  errorCode?: string;
  errorMessage?: string;
}

/** `false` = the server answered "non configurato": photos stay on this device. Re-checked after a while. */
const UNAVAILABLE_FOR_MS = 15 * 60_000;
let unavailableUntil = 0;
export const attachmentsAvailable = (now = Date.now()) => now >= unavailableUntil;
export const resetAttachmentsAvailability = () => { unavailableUntil = 0; };

/** Persist a file for upload; works offline. `prepare` is replaceable where there is no canvas (tests). */
export async function enqueueAttachment(
  request: Omit<UploadRequest, 'id'> & { id?: string },
  file: Blob,
  userId: string,
  prepare: typeof prepareFile = prepareFile,
): Promise<AttachmentUpload> {
  const prepared = await prepare(file, request.kind);
  return await stageUpload({ ...request, ...prepared, id: request.id ?? crypto.randomUUID() }, userId) as AttachmentUpload;
}

export async function listAttachmentUploads(userId: string): Promise<AttachmentUpload[]> {
  return (await listUploads(userId) as AttachmentUpload[]).sort((a, b) => a.createdAt - b.createdAt);
}

/** Bytes of a queued upload, for previews and for the PDF while it is not on the server. */
export async function readUploadData(record: Pick<AttachmentUpload, 'blobRef'>, userId: string): Promise<string | null> {
  const out = await withOfflineTransaction(userId, ['blobs'], 'readonly', tx => {
    const result: { dataUrl: string | null } = { dataUrl: null };
    const read = tx.objectStore('blobs').get(record.blobRef);
    read.onsuccess = () => { result.dataUrl = read.result?.dataUrl ?? null; };
    return result;
  });
  return out.dataUrl;
}

/** Give up on a queued file; its bytes go only if no quote references them. */
export const discardUpload = (id: string, userId: string) => finishUpload(id, userId);

/** Put a refused upload back in the queue ("Riprova"). */
export const retryUpload = (id: string, userId: string) =>
  updateUpload(id, { status: 'pending', nextAttemptAt: 0, attempts: 0, errorCode: undefined, errorMessage: undefined }, userId);

// Refusals that the same bytes and request will always receive again.
const PERMANENT = new Set(['INVALID_REQUEST', 'INVALID_FILE', 'TYPE_NOT_ALLOWED', 'TOO_LARGE', 'ID_CONFLICT', 'QUOTA_EXCEEDED']);
// Nothing else can succeed right now: stop the pass.
const STOPS_PASS = new Set(['NETWORK', 'SESSION_REQUIRED', 'SESSION_INVALID', 'NOT_CONFIGURED', 'RATE_LIMITED']);

export interface ProcessOptions {
  deps?: AttachmentDeps;
  now?: () => number;
  /**
   * Called after the server confirmed the file and before the local record is
   * dropped: link the attachment to the document here. A throw keeps the record.
   */
  onUploaded?: (record: AttachmentUpload) => Promise<void> | void;
}
export interface ProcessResult { uploaded: number; remaining: number; stopped?: string }

const running = new Map<string, Promise<ProcessResult>>();

/** Upload what is due, one file at a time. Concurrent calls for a user share the same pass. */
export function processUploads(userId: string, options: ProcessOptions = {}): Promise<ProcessResult> {
  let pass = running.get(userId);
  if (!pass) {
    pass = runPass(userId, options).finally(() => running.delete(userId));
    running.set(userId, pass);
  }
  return pass;
}

async function runPass(userId: string, { deps = defaultDeps, now = Date.now, onUploaded }: ProcessOptions): Promise<ProcessResult> {
  const queued = await listAttachmentUploads(userId);
  let uploaded = 0;
  let stopped: string | undefined = attachmentsAvailable(now()) ? undefined : 'NOT_CONFIGURED';
  for (const record of queued) {
    if (stopped) break;
    // 'uploading' left behind by a closed tab is simply tried again: the server is idempotent by id.
    if (record.status === 'failed' || (record.nextAttemptAt ?? 0) > now()) continue;
    const dataUrl = await readUploadData(record, userId);
    if (!dataUrl) {
      await updateUpload(record.id, { status: 'failed', errorCode: 'INVALID_FILE', errorMessage: 'La foto non è più su questo dispositivo.' }, userId);
      continue;
    }
    await updateUpload(record.id, { status: 'uploading' }, userId);
    try {
      const { id, kind, quoteId, clientId, workspaceId, caption, visibility, mime, bytes, sha256, width, height } = record;
      await uploadFile({ id, kind, quoteId, clientId, workspaceId, caption, visibility }, { dataUrl, mime, bytes, sha256, width, height }, deps);
      await onUploaded?.(record);
      await finishUpload(record.id, userId);
      uploaded++;
    } catch (error) {
      const code = error instanceof AttachmentError ? error.code : 'UPLOAD_FAILED';
      const errorMessage = error instanceof AttachmentError ? error.message : 'Caricamento non riuscito.';
      if (STOPS_PASS.has(code)) stopped = code;
      if (code === 'NOT_CONFIGURED') unavailableUntil = now() + UNAVAILABLE_FOR_MS;
      if (PERMANENT.has(code)) {
        await updateUpload(record.id, { status: 'failed', errorCode: code, errorMessage }, userId);
      } else {
        // Offline or not configured is not the file's fault: no backoff, the next trigger tries again.
        const attempts = code === 'NETWORK' || code === 'NOT_CONFIGURED' ? record.attempts ?? 0 : (record.attempts ?? 0) + 1;
        await updateUpload(record.id, {
          status: 'pending', attempts, errorCode: code, errorMessage,
          nextAttemptAt: attempts > (record.attempts ?? 0) ? now() + backoffDelay(attempts) : 0,
        }, userId);
      }
    }
  }
  return { uploaded, remaining: (await listUploads(userId)).length, ...(stopped ? { stopped } : {}) };
}

/** Run the queue now and again whenever the network returns or the app comes back. Returns a stop function. */
export function startUploadQueue(userId: string, options: ProcessOptions = {}): () => void {
  const run = () => { if (navigator.onLine !== false) void processUploads(userId, options).catch(() => {}); };
  const timer = setInterval(run, 60_000);
  window.addEventListener('online', run);
  window.addEventListener('focus', run);
  run();
  return () => { clearInterval(timer); window.removeEventListener('online', run); window.removeEventListener('focus', run); };
}
