// Short-lived download URLs, asked on demand and kept in memory only (never
// persisted: they expire and they grant access to whoever holds them).

import { callAttachmentsApi, defaultDeps, type AttachmentDeps } from './upload';

const cache = new Map<string, { url: string; expires: number }>();
const MARGIN_MS = 30_000;

/** Signed URL of a ready attachment. The key includes the user: another session never reuses it. */
export async function getAttachmentUrl(id: string, userId: string, deps: AttachmentDeps = defaultDeps, now = Date.now()): Promise<string> {
  const key = `${userId}|${id}`;
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.url;
  const result = await callAttachmentsApi<{ url: string; expiresIn: number }>({ op: 'url', id }, deps);
  cache.set(key, { url: result.url, expires: now + result.expiresIn * 1000 - MARGIN_MS });
  return result.url;
}

/** Trash the file on the server. */
export async function deleteAttachment(id: string, userId: string, deps: AttachmentDeps = defaultDeps): Promise<void> {
  await callAttachmentsApi({ op: 'delete', id }, deps);
  cache.delete(`${userId}|${id}`);
}

export const clearAttachmentUrls = () => cache.clear();
