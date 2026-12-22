// Upload state and thumbnail URL of the photos of one quote (#61). The document holds data URLs:
// thumbnails are blob URLs made from them, or signed URLs when the bytes are only on the storage.
import { useCallback, useEffect, useRef, useState } from 'react';
import { photoUploadStates, type PhotoLink } from '../services/attachments/migrator';
import { dataUrlBytes } from '../services/attachments/upload';
import { getAttachmentUrl } from '../services/attachments/urls';
import { retryUpload } from '../services/attachments/queue';
import { logger } from '../services/logger';
import type { UploadState } from '../components/AttachmentThumb';

export interface StoredPhoto { id: string; dataUrl?: string; attachmentId?: string }

type Queued = Awaited<ReturnType<typeof photoUploadStates>>;

function useThumbUrls(photos: StoredPhoto[], userId: string): Map<string, string> {
  const cache = useRef(new Map<string, { source: string; url: string }>());
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  useEffect(() => () => {
    cache.current.forEach(entry => { if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url); });
    cache.current.clear();
  }, []);
  useEffect(() => {
    let alive = true;
    const publish = () => { if (alive) setUrls(new Map(Array.from(cache.current, ([id, entry]) => [id, entry.url]))); };
    for (const photo of photos) {
      const source = photo.dataUrl || photo.attachmentId || '';
      const known = cache.current.get(photo.id);
      // A signed URL expires: it is asked again (the URL cache answers while it is still good).
      if (known && known.source === source && known.url.startsWith('blob:')) continue;
      if (photo.dataUrl?.startsWith('data:')) {
        try {
          const type = photo.dataUrl.slice(5, photo.dataUrl.indexOf(';'));
          const url = URL.createObjectURL(new Blob([dataUrlBytes(photo.dataUrl)], { type }));
          if (known?.url.startsWith('blob:')) URL.revokeObjectURL(known.url);
          cache.current.set(photo.id, { source, url });
        } catch (error) { logger.warn('photo.thumbnail_failed', { error }); }
      } else if (photo.attachmentId && navigator.onLine !== false) {
        void getAttachmentUrl(photo.attachmentId, userId).then(url => { cache.current.set(photo.id, { source, url }); publish(); }, () => {});
      }
    }
    publish();
    return () => { alive = false; };
  }, [photos, userId]);
  return urls;
}

/** `saved`: ids already in the stored quote; only those are picked up by the sync. */
export function usePhotoStates(photos: StoredPhoto[], quoteId: string, userId: string, saved?: ReadonlySet<string>) {
  const [queued, setQueued] = useState<Queued>(new Map());
  const [linked, setLinked] = useState<ReadonlySet<string>>(new Set());
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const urls = useThumbUrls(photos, userId);

  const refresh = useCallback(() => {
    setOnline(navigator.onLine !== false);
    void photoUploadStates(userId, quoteId).then(setQueued, () => {});
  }, [userId, quoteId]);

  useEffect(() => {
    const onLink = (event: Event) => {
      const link = (event as CustomEvent<PhotoLink>).detail;
      if (link?.quoteId === quoteId) setLinked(previous => new Set(previous).add(link.photoId));
    };
    const events = ['myllo:queue', 'myllo:records-changed', 'online', 'offline'];
    events.forEach(name => window.addEventListener(name, refresh));
    window.addEventListener('myllo:photo-link', onLink);
    return () => {
      events.forEach(name => window.removeEventListener(name, refresh));
      window.removeEventListener('myllo:photo-link', onLink);
    };
  }, [refresh, quoteId]);
  useEffect(refresh, [refresh, photos]);

  const stateOf = (photo: StoredPhoto): { state: UploadState; error?: string } => {
    if (photo.attachmentId || linked.has(photo.id)) return { state: 'ready' };
    const record = queued.get(photo.id);
    if (record?.status === 'failed') return { state: 'failed', error: record.error };
    if (record?.status === 'uploading') return { state: 'uploading' };
    if (record) return { state: !online || record.errorCode === 'NETWORK' ? 'waiting-network' : 'queued' };
    if (!photo.dataUrl || (saved && !saved.has(photo.id))) return { state: 'local' };
    return { state: online ? 'queued' : 'waiting-network' };
  };

  // Queue records change while a file is being sent without announcing it.
  const pending = photos.some(photo => ['queued', 'uploading'].includes(stateOf(photo).state));
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(refresh, 2_000);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  const retry = (id: string) => {
    const record = queued.get(id);
    if (!record) return;
    // The running sync (App) listens to this event; syncing from here would write under the editor.
    void retryUpload(record.uploadId, userId).then(() => { window.dispatchEvent(new Event('myllo:queue')); refresh(); }, () => {});
  };

  return { urls, stateOf, retry };
}
