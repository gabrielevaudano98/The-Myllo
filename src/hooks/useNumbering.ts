// The codes of the quotes of the active impresa (Impostazioni › Numerazione). Read and saved online only:
// the count lives on the server, so two devices never give the same code.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../contexts/SessionContext';
import type { QuoteNumbering } from '../domain/quoteNumbering';
import { logger } from '../services/logger';
import { membersApi } from '../services/remote/members';
import { isNumberingForbidden, isNumberingUnavailable, numberingApi, type NumberingApi } from '../services/remote/quoteNumbering';
import { personalWorkspaceId } from '../services/workspace';

export type NumberingStatus = 'loading' | 'ready' | 'unavailable' | 'failed';
export interface QuoteNumberingState {
  status: NumberingStatus;
  value: QuoteNumbering | null;
  onRetry: () => void;
  onSave: (value: QuoteNumbering, setNext: boolean) => Promise<QuoteNumbering>;
}

export function useQuoteNumbering(api: NumberingApi = numberingApi, ensureWorkspace: () => Promise<unknown> = membersApi.ensureWorkspace): QuoteNumberingState {
  const { userId, workspaceId, provisional } = useSession();
  const [data, setData] = useState<{ status: NumberingStatus; value: QuoteNumbering | null }>({ status: 'loading', value: null });
  // A late answer never replaces the one of a newer request (another impresa, a save in between).
  const request = useRef(0);
  const forget = useCallback(() => { request.current++; }, []);

  const load = useCallback(async () => {
    const mine = ++request.current;
    if (!userId) return;
    // Remote work waits for a verified session; offline there is none to wait for.
    if (provisional) { if (!navigator.onLine) setData({ status: 'failed', value: null }); return; }
    if (!workspaceId) { setData({ status: 'unavailable', value: null }); return; }
    try {
      let value: QuoteNumbering;
      try { value = await api.read(workspaceId); }
      catch (error) {
        // A new account has no impresa on the server until its first save.
        if (!isNumberingForbidden(error) || workspaceId !== personalWorkspaceId(userId)) throw error;
        await ensureWorkspace();
        value = await api.read(workspaceId);
      }
      if (mine === request.current) setData({ status: 'ready', value });
    } catch (error) {
      if (mine !== request.current) return;
      const unavailable = isNumberingUnavailable(error);
      // Offline: what was already read stays on screen.
      setData(previous => previous.value ? previous : { status: unavailable ? 'unavailable' : 'failed', value: null });
      if (!unavailable) logger.warn('numbering.load_failed', { error });
    }
  }, [api, ensureWorkspace, userId, workspaceId, provisional]);

  useEffect(() => {
    setData({ status: 'loading', value: null });
    void load();
    window.addEventListener('online', load);
    return () => { forget(); window.removeEventListener('online', load); };
  }, [load, forget]);

  return {
    ...data,
    onRetry: () => { setData({ status: 'loading', value: null }); void load(); },
    onSave: async (value, setNext) => {
      if (provisional) throw new Error('numbering: session not verified');
      const saved = await api.save(workspaceId!, value, setNext);
      forget();
      setData({ status: 'ready', value: saved });
      return saved;
    },
  };
}
