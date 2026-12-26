// Data of the Home «Da fare»: the last server snapshot kept on the device (works offline), overlaid
// with what is still waiting in the queue (sends, outcomes, reminders).
import { useCallback, useEffect, useState } from 'react';
import { commercialApi, type CommercialSnapshot } from '../services/remote/followUps';
import { getEntity, listEntities } from '../services/localStore';
import { withOfflineTransaction } from '../services/offline';
import { FOLLOW_UP_KIND, type LocalFollowUp } from '../services/outbox/followUpOps';
import { STATUS_KIND } from '../services/outbox/revisionOps';
import type { CommercialRecord } from '../domain/commercialStats';
import type { QuoteStatusRecord } from '../domain/quoteLifecycle';
import type { DeliveryRow } from '../domain/delivery';

const SNAPSHOT_KIND = 'commercialSnapshot';

export interface CommercialData {
  records: Map<string, CommercialRecord>;
  deliveries: DeliveryRow[];
  followUpAvailable: boolean;
  followUpAssignable?: boolean;
  /** No server snapshot yet: a quote without a record is unknown, not a draft. */
  partial?: boolean;
}

type LocalStatus = QuoteStatusRecord & { pending?: boolean };
const changedAt = (r: QuoteStatusRecord) => Math.max(...[r.statusChangedAt, r.lastSentAt, r.archivedAt].map(v => Date.parse(v ?? '') || 0));

/** Queued changes win; a confirmed local state wins only if newer than the snapshot. */
export function mergeCommercial(snapshot: CommercialSnapshot | null, local: readonly LocalStatus[], reminders: readonly LocalFollowUp[]): CommercialData | null {
  if (!snapshot && !local.length) return null;
  const records = new Map<string, CommercialRecord>((snapshot?.records ?? []).map(r => [r.quoteId, r]));
  for (const state of local) {
    const server = records.get(state.quoteId);
    if (server && !state.pending && changedAt(state) <= changedAt(server)) continue;
    const resent = !!state.lastSentRevisionId && state.lastSentRevisionId !== server?.lastSentRevisionId;
    const closed = state.status === 'accepted' || state.status === 'rejected';
    records.set(state.quoteId, {
      ...server, ...state,
      totals: resent ? null : server?.totals,
      followUpOn: closed ? null : server?.followUpOn,
    });
  }
  const followUpAvailable = !!snapshot?.followUpAvailable;
  for (const reminder of reminders) {
    const record = records.get(reminder.quoteId);
    if (record && record.status === 'sent') records.set(reminder.quoteId, { ...record, followUpOn: reminder.on, followUpSnoozed: reminder.snoozed,
      followUpAssignee: reminder.on ? reminder.assignee === undefined ? record.followUpAssignee : reminder.assignee : null });
  }
  return { records, deliveries: snapshot?.deliveries ?? [], followUpAvailable, ...(snapshot?.followUpAssignable ? { followUpAssignable: true } : {}), ...(snapshot ? {} : { partial: true }) };
}

async function readLocal(userId: string): Promise<CommercialData | null> {
  const [snapshot, states, reminders] = await Promise.all([
    getEntity<CommercialSnapshot>(SNAPSHOT_KIND, 'server', userId),
    listEntities<LocalStatus>(STATUS_KIND, userId),
    listEntities<LocalFollowUp>(FOLLOW_UP_KIND, userId),
  ]);
  return mergeCommercial(snapshot?.value ?? null, states.map(r => r.value), reminders.map(r => r.value));
}

/** Store the server answer and drop confirmed reminders it now contains. No `records` flag: a cache write must not look like a queue change. */
async function writeSnapshot(snapshot: CommercialSnapshot, userId: string): Promise<void> {
  await withOfflineTransaction(userId, ['entities'], 'readwrite', tx => {
    const store = tx.objectStore('entities');
    store.put({ kind: SNAPSHOT_KIND, id: 'server', value: snapshot, updatedAt: Date.now() });
    const cursor = store.index('by_kind').openCursor(IDBKeyRange.only(FOLLOW_UP_KIND));
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      if (!(item.value as { value: LocalFollowUp }).value.pending) item.delete();
      item.continue();
    };
  });
}

/**
 * `enabled` false (fixtures) reads nothing. `remote` false (identity not verified yet, #58 C2) shows
 * the device copy only and asks the server once it turns true. null = nothing to show.
 */
export function useCommercialData(userId: string | null, workspaceId: string | null, enabled = true, remote = true) {
  const [data, setData] = useState<CommercialData | null>(null);
  const reload = useCallback(async () => {
    if (userId) setData(await readLocal(userId));
  }, [userId]);

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => readLocal(userId).then(next => { if (active) setData(next); }).catch(() => {});
    const refresh = async () => {
      if (!navigator.onLine || !remote) return;
      try {
        const snapshot = await commercialApi.snapshot(workspaceId);
        if (!active || !snapshot) return;
        await writeSnapshot(snapshot, userId);
        await show();
      } catch { /* offline or server unavailable: the device copy stays */ }
    };
    const onQueue = () => {
      void show();
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 3000);
    };
    void show();
    void refresh();
    // Back to the app: the customer may have answered from the link in the meantime (#57).
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('myllo:queue', onQueue);
    window.addEventListener('online', onQueue);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('myllo:queue', onQueue);
      window.removeEventListener('online', onQueue);
    };
  }, [userId, workspaceId, enabled, remote]);

  return { data, reload };
}
