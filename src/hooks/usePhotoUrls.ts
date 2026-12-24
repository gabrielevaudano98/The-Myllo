// Display URLs of photos for the «prima e dopo» gallery (#61): the bytes on the device when present,
// else a short-lived signed URL of the private storage (asked once per photo, kept in memory only).
import { useContext, useEffect, useState } from 'react';
import { SessionContext } from '../contexts/SessionContext';
import { importWithRetry } from '../services/chunkRecovery';

export interface PhotoSource { key: string; dataUrl?: string; attachmentId?: string }

export function usePhotoUrls(photos: readonly PhotoSource[]): Record<string, string | undefined> {
  const userId = useContext(SessionContext)?.userId ?? null;
  const [remote, setRemote] = useState<Record<string, string>>({});
  const wanted = photos.filter(photo => !photo.dataUrl && photo.attachmentId).map(photo => `${photo.key}|${photo.attachmentId}`).join(',');
  useEffect(() => {
    if (!userId || !wanted || !navigator.onLine) return;
    let active = true;
    void importWithRetry(() => import('../services/attachments/urls')).then(({ getAttachmentUrl }) => {
      for (const entry of wanted.split(',')) {
        const [key, id] = entry.split('|');
        getAttachmentUrl(id, userId).then(url => { if (active) setRemote(previous => ({ ...previous, [key]: url })); }, () => { /* shown as «su un altro dispositivo» */ });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [userId, wanted]);
  return Object.fromEntries(photos.map(photo => [photo.key, photo.dataUrl || remote[photo.key]]));
}
