import { useCallback, useContext, useEffect, useRef } from 'react';
import { SESSION_ENDED_EVENT, SessionContext } from '../contexts/SessionContext';
import { logger } from '../services/logger';
import { discardSessionDraft, loadSessionDraft, saveSessionDraft, type SessionDraftKind } from '../services/sessionDrafts';

/**
 * Keeps unsaved work of a screen when the session ends under it (#4) and gives it back when the
 * same account reopens the same document. `capture` returns null when there is nothing to keep.
 * Returns a function that deletes the kept copy once it is saved or given up.
 */
export function useSessionDraft<T>(kind: SessionDraftKind, id: string, capture: () => T | null, restore: (value: T) => void) {
  const userId = useContext(SessionContext)?.userId ?? null;
  const latest = useRef({ capture, restore });
  latest.current = { capture, restore };

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    loadSessionDraft<T>(userId, kind, id)
      .then(value => { if (alive && value) latest.current.restore(value); })
      .catch(error => logger.warn('session.draft_unreadable', { error }));
    const keep = () => {
      const value = latest.current.capture();
      if (value) void saveSessionDraft(userId, kind, id, value).catch(error => logger.warn('session.draft_not_kept', { error }));
    };
    window.addEventListener(SESSION_ENDED_EVENT, keep);
    return () => { alive = false; window.removeEventListener(SESSION_ENDED_EVENT, keep); };
  }, [userId, kind, id]);

  // Resolves when the copy is gone: wait for it before reloading, or the page may leave first.
  return useCallback(async () => {
    if (userId) await discardSessionDraft(userId, kind, id).catch(() => { /* offered again next time */ });
  }, [userId, kind, id]);
}
