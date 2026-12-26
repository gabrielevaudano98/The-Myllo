// Outbox operation for «Ricordami di richiamare» (#64). Registered at startup (index.tsx).
// Keyed on `quote:<id>` like finalizeQuote, so a reminder set right after sending offline replays
// after the send is recorded. The local row only holds what is not yet confirmed by the server.
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { scheduleSync, withOfflineTransaction } from '../offline';
import { entityKey } from '../localStore';
import { commercialApi } from '../remote/followUps';
import { isIsoDate } from '../../domain/quoteLifecycle';

export const SET_FOLLOW_UP = 'setFollowUp';
export const FOLLOW_UP_KIND = 'followUp';

export interface FollowUpPayload {
  quoteId: string;
  /** null = «Fatto». */
  on: string | null;
  snoozed: boolean;
  /** Who makes the call (user id); null = nobody in particular; absent = as it was. */
  assignee?: string | null;
}
export interface LocalFollowUp extends FollowUpPayload { pending: boolean }

const valid = (p: FollowUpPayload) => !!p && typeof p.quoteId === 'string' && !!p.quoteId && (p.on === null || isIsoDate(p.on)) && typeof p.snoozed === 'boolean';

const operation: OutboxOperation<FollowUpPayload, void> = {
  type: SET_FOLLOW_UP,
  keys: payload => valid(payload) ? [`quote:${payload.quoteId}`] : null,
  // Both writes set a value, so a replay after a lost answer changes nothing.
  run: async payload => {
    await commercialApi.setFollowUp(payload.quoteId, payload.on, payload.snoozed);
    if (payload.on && payload.assignee !== undefined) await commercialApi.assignFollowUp(payload.quoteId, payload.assignee);
  },
  ackStores: ['entities'],
  onAcknowledged(tx, payload) {
    const store = tx.objectStore('entities');
    const read = store.get([FOLLOW_UP_KIND, payload.quoteId]);
    read.onsuccess = () => {
      const row = read.result as { value?: LocalFollowUp } | undefined;
      // A later change may already be queued: only the matching value is confirmed.
      if (row?.value && row.value.on === payload.on && row.value.snoozed === payload.snoozed && row.value.assignee === payload.assignee) {
        store.put({ ...row, value: { ...row.value, pending: false } });
      }
    };
  },
  label: () => 'Promemoria di richiamo',
};

export function registerFollowUpOperations() {
  if (!getOperation(SET_FOLLOW_UP)) registerOperation(operation);
}
registerFollowUpOperations();

/** Save locally and queue, atomically. Also the hook for «Ricordami tra 3/7 giorni» after a send. */
export async function stageFollowUp(quoteId: string, on: string | null, userId: string, options: { snoozed?: boolean; assignee?: string | null } = {}): Promise<void> {
  const payload: FollowUpPayload = { quoteId, on, snoozed: on !== null && !!options.snoozed, ...(on !== null && options.assignee !== undefined ? { assignee: options.assignee } : {}) };
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    context.enqueue(SET_FOLLOW_UP, payload, [entityKey(FOLLOW_UP_KIND, quoteId)]);
    tx.objectStore('entities').put({ kind: FOLLOW_UP_KIND, id: quoteId, value: { ...payload, pending: true }, parent: quoteId, updatedAt: Date.now() });
  }, { records: true });
  if (navigator.onLine) scheduleSync(userId);
}
