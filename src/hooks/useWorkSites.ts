// Cantieri of the workspace (#62 C2): device copy first, then the server; writes are queued.
// `available` false = the server does not have migration 0016 (nothing new is shown).
import { useCallback, useContext, useEffect, useState } from 'react';
import type { Cantiere } from '../../types';
import { SessionContext } from '../contexts/SessionContext';
import { loadLocalWorkSites, loadWorkSites, removeWorkSite, stageWorkSite, type LoadedSites } from '../services/outbox/workSiteOps';
import { scheduleSync } from '../services/offline';
import { activeRole } from '../services/workspace';
import { logger } from '../services/logger';

export function useWorkSites(enabled = true) {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const [data, setData] = useState<LoadedSites & { loading: boolean }>({ items: [], state: 'unknown', fresh: false, loading: true });

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    const show = (loaded: LoadedSites, loading = false) => { if (active) setData({ ...loaded, loading }); };
    void loadLocalWorkSites(userId).then(loaded => show(loaded, true)).catch(() => {});
    const refresh = () => loadWorkSites(userId).then(loaded => show(loaded))
      .catch(error => { logger.warn('sites.load_failed', { error: (error as Error)?.name }); if (active) setData(previous => ({ ...previous, loading: false })); });
    void refresh();
    window.addEventListener('online', refresh);
    return () => { active = false; window.removeEventListener('online', refresh); };
  }, [enabled, userId]);

  const sync = useCallback(() => { if (userId && navigator.onLine) scheduleSync(userId); }, [userId]);

  const save = useCallback(async (site: Cantiere, isNew: boolean) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await stageWorkSite(site, userId, { isNew });
    setData(previous => ({ ...previous, items: [...previous.items.filter(other => other.id !== site.id), site] }));
    sync();
  }, [userId, sync]);

  const remove = useCallback(async (site: Cantiere) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await removeWorkSite(site, userId);
    setData(previous => ({ ...previous, items: previous.items.filter(other => other.id !== site.id) }));
    sync();
  }, [userId, sync]);

  const role = userId ? activeRole(userId) : null;
  return {
    sites: data.items,
    state: data.loading && data.state !== 'ready' ? 'loading' as const : data.state,
    fresh: data.fresh,
    available: data.state !== 'unavailable',
    canWrite: role === 'owner' || role === 'member',
    save,
    /** Only the Titolare deletes (the server refuses anyone else). */
    remove: role === 'owner' ? remove : undefined,
  };
}
