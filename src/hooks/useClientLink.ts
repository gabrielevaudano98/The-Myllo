// Customer link of one quote (#57): activity from the server, kept on the device for offline reading,
// reloaded when the app comes back to the foreground. null = nothing to show or 0008 not applied.
import { useCallback, useEffect, useState } from 'react';
import { cacheEntities, getEntity } from '../services/localStore';
import { isSharesUnavailable, sharesApi, type ClientActivity } from '../services/remote/shares';
import { logger } from '../services/logger';

const KIND = 'clientActivity';

export function useClientLink(quoteId: string, userId: string | null) {
  const [activity, setActivity] = useState<ClientActivity | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine !== false);

  const load = useCallback(async () => {
    if (!userId) return;
    setOnline(navigator.onLine !== false);
    if (!navigator.onLine) return;
    try {
      const next = await sharesApi.listActivity(quoteId);
      setActivity(next);
      await cacheEntities(KIND, [{ id: quoteId, value: next, parent: quoteId }], userId);
    } catch (error) {
      if (isSharesUnavailable(error)) setActivity(null);
      else logger.warn('quote.client_activity_failed', { error });
    }
  }, [quoteId, userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void getEntity<ClientActivity>(KIND, quoteId, userId).then(row => { if (active && row) setActivity(current => current ?? row.value); }, () => {});
    void load();
    // A queued share reaches the server a moment after the queue changes.
    const later = () => { clearTimeout(timer); timer = setTimeout(() => void load(), 2000); };
    const visible = () => { if (document.visibilityState === 'visible') void load(); };
    const offline = () => setOnline(false);
    window.addEventListener('myllo:queue', later);
    window.addEventListener('online', later);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('myllo:queue', later);
      window.removeEventListener('online', later);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [quoteId, userId, load]);

  /** Idempotent on the server; throws if any link could not be revoked. */
  const revoke = useCallback(async (shareIds: readonly string[]) => {
    try {
      for (const id of shareIds) await sharesApi.revokeShare(id);
    } finally {
      await load();
    }
  }, [load]);

  return { activity, online, revoke };
}
