// Preparing a file and moving it to the private storage (#61). The bytes go
// straight from the device to a presigned URL; api/attachments only signs and
// verifies. Network dependencies are injectable so the queue can be tested.

import { getAccessToken } from '../auth';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1600;
const JPEG_QUALITY = 0.82;

export type UploadKind = 'reference' | 'rendering' | 'site' | 'revision_pdf' | 'logo';
export type UploadMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export interface PreparedFile { dataUrl: string; mime: UploadMime; bytes: number; sha256: string; width?: number; height?: number }

export interface AttachmentDeps {
  fetch: typeof fetch;
  getToken: () => Promise<string | null>;
}
export const defaultDeps: AttachmentDeps = { fetch: (...args) => fetch(...args), getToken: getAccessToken };

/** `code` comes from the API (or NETWORK / SESSION_REQUIRED / UPLOAD_FAILED); `status` 0 = never reached the server. */
export class AttachmentError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'AttachmentError';
    this.code = code;
    this.status = status;
  }
}

export function dataUrlBytes(dataUrl: string): Uint8Array<ArrayBuffer> {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function describe(dataUrl: string, mime: UploadMime, size?: { width: number; height: number }): Promise<PreparedFile> {
  const bytes = dataUrlBytes(dataUrl);
  if (!bytes.length) throw new AttachmentError('INVALID_FILE', 0, 'Il file è vuoto.');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new AttachmentError('TOO_LARGE', 413, 'File troppo grande: il massimo è 10 MB.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return { dataUrl, mime, bytes: bytes.length, sha256, ...size };
}

const readDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new AttachmentError('INVALID_FILE', 0, 'Lettura del file non riuscita.'));
  reader.readAsDataURL(file);
});

/**
 * Images are always redrawn (smaller, and without the camera's EXIF position):
 * JPEG, or PNG for a logo that may be transparent. HEIC works only where the
 * browser can decode it. PDF is passed through, only for a sent revision.
 */
export async function prepareFile(file: Blob, kind: UploadKind): Promise<PreparedFile> {
  if (kind === 'revision_pdf') {
    if (file.type !== 'application/pdf') throw new AttachmentError('TYPE_NOT_ALLOWED', 415, 'Serve un PDF.');
    return describe(await readDataUrl(file), 'application/pdf');
  }
  if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/.test(file.type)) throw new AttachmentError('TYPE_NOT_ALLOWED', 415, 'Formato non ammesso: scegli una foto.');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new AttachmentError('TYPE_NOT_ALLOWED', 415, 'Questo dispositivo non riesce a leggere la foto: salvala in JPEG e riprova.');
  });
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    const size = { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) };
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new AttachmentError('INVALID_FILE', 0, 'Elaborazione della foto non riuscita.');
    const mime: UploadMime = kind === 'logo' && file.type !== 'image/jpeg' ? 'image/png' : 'image/jpeg';
    if (mime === 'image/jpeg') {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, size.width, size.height);
    }
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    return await describe(canvas.toDataURL(mime, JPEG_QUALITY), mime, size);
  } finally {
    bitmap.close();
  }
}

/** POST /api/attachments with the current session. */
export async function callAttachmentsApi<T>(body: { op: 'upload' | 'complete' | 'url' | 'delete'; id: string; [field: string]: unknown }, deps: AttachmentDeps = defaultDeps): Promise<T> {
  let response: Response;
  let token: string | null;
  try {
    token = await deps.getToken();
    if (!token) throw new AttachmentError('SESSION_REQUIRED', 401, 'Accedi per caricare le foto.');
    response = await deps.fetch('/api/attachments', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  } catch (error) {
    if (error instanceof AttachmentError) throw error;
    throw new AttachmentError('NETWORK', 0, 'In attesa di rete.');
  }
  const result = await response.json().catch(() => null) as { code?: string; error?: string } | null;
  if (!response.ok || !result) throw new AttachmentError(result?.code ?? 'UPLOAD_FAILED', response.status, result?.error ?? 'Caricamento non riuscito.');
  return result as T;
}

interface UploadTicket { status: 'pending' | 'ready'; upload?: { url: string; method: 'PUT'; headers: Record<string, string> } }

export interface UploadRequest {
  id: string;
  kind: UploadKind;
  quoteId?: string;
  clientId?: string;
  workspaceId?: string;
  caption?: string;
  visibility?: 'client' | 'internal';
}

/** One full attempt: sign, PUT the whole object, confirm. Safe to repeat with the same id. */
export async function uploadFile(request: UploadRequest, file: PreparedFile, deps: AttachmentDeps = defaultDeps): Promise<void> {
  const { dataUrl, mime, bytes, sha256, width, height } = file;
  const ticket = await callAttachmentsApi<UploadTicket>({ ...request, op: 'upload', mime, bytes, sha256, width, height }, deps);
  if (ticket.status === 'ready') return;
  if (!ticket.upload) throw new AttachmentError('UPLOAD_FAILED', 502, 'Caricamento non riuscito.');
  let response: Response;
  try {
    response = await deps.fetch(ticket.upload.url, { method: ticket.upload.method, headers: ticket.upload.headers, body: new Blob([dataUrlBytes(dataUrl)], { type: mime }) });
  } catch {
    throw new AttachmentError('NETWORK', 0, 'In attesa di rete.');
  }
  if (!response.ok) throw new AttachmentError('UPLOAD_FAILED', response.status, 'Caricamento non riuscito.');
  await callAttachmentsApi({ op: 'complete', id: request.id }, deps);
}
