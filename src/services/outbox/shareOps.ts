// Outbox operation for customer links (#57, P3-A). Registered at startup (index.tsx).
// The token is generated on the device and only its hash travels (myllo_create_share is idempotent
// for share id + hash), so «Copia link» works offline: the link opens once this entry replays.
// Keyed on `quote:<id>`: it replays after the finalizeQuote that records the revision it points to.
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { queueStatus, retryQueueEntry, scheduleSync, withOfflineTransaction } from '../offline';
import { entityKey, getEntity } from '../localStore';
import { shareRefusal, sharesApi, type CreatedShare } from '../remote/shares';
import { isUuid } from '../../domain/revisionSnapshot';

export const CREATE_SHARE = 'createShare';
export const SHARE_KIND = 'quoteShare';

export interface SharePayload {
  shareId: string;
  quoteId: string;
  revisionId: string;
  tokenHash: string;
}

const valid = (p: SharePayload) => !!p && isUuid(p.shareId) && isUuid(p.revisionId) && typeof p.quoteId === 'string' && !!p.quoteId
  && typeof p.tokenHash === 'string' && /^[0-9a-f]{64}$/i.test(p.tokenHash);

type ShareResult = CreatedShare | { refused: string };

const operation: OutboxOperation<SharePayload, ShareResult> = {
  type: CREATE_SHARE,
  keys: payload => valid(payload) ? [`quote:${payload.quoteId}`] : null,
  // A refusal is final (the sent revision never changes): the entry ends here and is remembered as refused.
  // Kept blocked, it would hold back every later change and every new link of the same quote.
  run: async payload => {
    try {
      return await sharesApi.createShare({ revisionId: payload.revisionId, shareId: payload.shareId, tokenHash: payload.tokenHash });
    } catch (error) {
      const refused = shareRefusal(error);
      if (refused) return { refused };
      throw error;
    }
  },
  ackStores: ['entities'],
  onAcknowledged(tx, payload, result) {
    const store = tx.objectStore('entities');
    const read = store.get([SHARE_KIND, payload.shareId]);
    read.onsuccess = () => {
      const row = read.result as { value?: Record<string, unknown> } | undefined;
      store.put({ ...(row ?? {}), kind: SHARE_KIND, id: payload.shareId, parent: payload.quoteId,
        value: { ...(row?.value ?? {}), ...payload, ...('refused' in result ? { refused: result.refused } : { expiresAt: result.expiresAt }), pending: false }, updatedAt: Date.now() });
    };
  },
  label: () => 'Link per il cliente',
};

export function registerShareOperations() {
  if (!getOperation(CREATE_SHARE)) registerOperation(operation);
}
registerShareOperations();

/** Queue the link of a revision, atomically with its local row. The token itself is never stored. */
export async function stageShare(payload: SharePayload, userId: string): Promise<void> {
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    context.enqueue(CREATE_SHARE, payload, [entityKey(SHARE_KIND, payload.shareId)]);
    tx.objectStore('entities').put({ kind: SHARE_KIND, id: payload.shareId, value: { ...payload, pending: true }, parent: payload.quoteId, updatedAt: Date.now() });
  }, { records: true });
  if (navigator.onLine) scheduleSync(userId);
}

/** What the server said about a link: `pending` while offline, still syncing or not answered yet. */
export type ShareActivation = { state: 'active' } | { state: 'pending' } | { state: 'refused'; code: string };

export async function shareActivation(shareId: string, userId: string): Promise<ShareActivation> {
  const row = await getEntity<{ pending?: boolean; refused?: string }>(SHARE_KIND, shareId, userId);
  if (!row || row.value.pending !== false) return { state: 'pending' };
  return row.value.refused ? { state: 'refused', code: row.value.refused } : { state: 'active' };
}

/** Resolves as soon as the server has answered for this link, or with `pending` after `timeoutMs`. */
export async function waitForShare(shareId: string, userId: string, timeoutMs = 15_000): Promise<ShareActivation> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await shareActivation(shareId, userId);
    if (result.state !== 'pending' || !navigator.onLine || Date.now() >= deadline) return result;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
}

/** Refused links left blocked in the queue by earlier builds: send them once more, so they end as refused. */
export async function releaseBlockedShares(userId: string): Promise<number> {
  const blocked = (await queueStatus(userId)).blockedOperations.filter(op => op.type === CREATE_SHARE);
  let released = 0;
  for (const op of blocked) if (await retryQueueEntry(op.key, userId)) released++;
  return released;
}
