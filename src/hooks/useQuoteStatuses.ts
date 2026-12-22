// Commercial state of every quote for the list rows (slot quote-status, `size="sm"`, read only).
// null on a server without 0005, or without a session (fixtures): no chip, as in 0.0.3.
import { useContext, useMemo, useSyncExternalStore } from 'react';
import { SessionContext } from '../contexts/SessionContext';
import { useCommercialData } from './useCommercialData';
import { statusView, type QuoteStatusView } from '../domain/quoteLifecycle';

export function useQuoteStatuses(): Map<string, QuoteStatusView> | null {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const { data } = useCommercialData(userId, session?.workspaceId ?? null, !!userId);
  return useMemo(() => data ? new Map([...data.records].map(([id, record]) => [id, statusView(record)])) : null, [data]);
}

const subscribeOnline = (change: () => void) => {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change); };
};

/** navigator.onLine, kept current (true where the browser does not say). */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine !== false, () => true);
}
