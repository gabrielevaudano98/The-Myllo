// Commercial state for the lists, the client sheet and the Home, with the two writes they offer.
// Same data (useCommercialData) and same queue as the editor (useQuoteCommerce.transition).
import { useCallback, useContext, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { useCrm } from '../contexts/CrmContext';
import { SessionContext } from '../contexts/SessionContext';
import { useCommercialData, type CommercialData } from './useCommercialData';
import { statusView, type QuoteStatus, type QuoteStatusView, type RejectReason, type StatusAction } from '../domain/quoteLifecycle';
import { stageFollowUp } from '../services/outbox/followUpOps';
import { stageTransition } from '../services/outbox/revisionOps';
import { scheduleSync } from '../services/offline';
import { errorMessage } from '../services/errors';

export type Outcome = 'accept' | 'reject';
const DONE: Record<StatusAction, string> = { accept: 'Segnato come accettato', reject: 'Segnato come rifiutato', send: 'Segnato come inviato', draft: 'Riportato a bozza' };

export interface CommercialOverrides {
  /** For fixtures: states and reminders instead of the device and server ones. */
  commercial?: CommercialData | null;
  onFollowUp?: (quoteId: string, on: string | null, snoozed: boolean, assignee?: string | null) => void;
  onOutcome?: (quoteId: string, outcome: StatusAction, reason?: RejectReason) => void;
}

// Last data read per account and impresa: coming back to a list shows the states at once, so it does not jump.
const lastSeen = new Map<string, CommercialData>();

export function useCommercialActions({ commercial, onFollowUp, onOutcome }: CommercialOverrides = {}) {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const own = useCommercialData(userId, session?.workspaceId ?? null, commercial === undefined && !!userId, !session?.provisional);
  const seenKey = userId ? `${userId}:${session?.workspaceId ?? ''}` : null;
  if (seenKey && own.data) lastSeen.set(seenKey, own.data);
  const recorded = commercial !== undefined ? commercial : own.data ?? (seenKey ? lastSeen.get(seenKey) ?? null : null);
  // Turned off in Impostazioni: the screens behave as when nothing is known about states and reminders.
  const data = useCrm() ? recorded : null;
  const statuses = useMemo((): Map<string, QuoteStatusView> | null =>
    data ? new Map([...data.records].map(([id, record]) => [id, statusView(record)])) : null, [data]);

  /** null = unknown on this device, or states turned off: there is nothing to change. */
  const statusOf = useCallback((quoteId: string): QuoteStatus | null =>
    data ? data.records.get(quoteId)?.status ?? (data.partial ? null : 'draft') : null, [data]);

  // The callbacks stay stable: rows are memoized.
  const latest = useRef({ data, userId, reload: own.reload, onFollowUp, onOutcome });
  latest.current = { data, userId, reload: own.reload, onFollowUp, onOutcome };

  const remind = useCallback((quoteId: string, on: string | null, snoozed = false, assignee?: string | null) => {
    const { userId, reload, onFollowUp } = latest.current;
    if (onFollowUp) return onFollowUp(quoteId, on, snoozed, assignee);
    if (!userId) return;
    void stageFollowUp(quoteId, on, userId, { snoozed, assignee }).then(reload)
      .then(() => { toast.success(on ? 'Promemoria salvato' : 'Richiamo segnato come fatto'); })
      .catch(error => toast.error(errorMessage(error)));
  }, []);

  const mark = useCallback((quoteId: string, outcome: StatusAction, reason?: RejectReason) => {
    const { userId, reload, data, onOutcome } = latest.current;
    if (onOutcome) return onOutcome(quoteId, outcome, reason);
    if (!userId) return;
    void stageTransition({ quoteId, action: outcome, ...(reason ? { reason } : {}) }, data?.records.get(quoteId) ?? null, userId)
      .then(async () => {
        if (navigator.onLine) scheduleSync(userId);
        await reload();
        toast.success(DONE[outcome]);
      })
      .catch(error => toast.error(errorMessage(error)));
  }, []);

  return { data, recorded, statuses, statusOf, remind, mark, canRemind: !!data?.followUpAvailable, canAssign: !!data?.followUpAssignable };
}
