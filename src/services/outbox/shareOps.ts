// Outbox operation for customer links (#57, P3-A). Registered at startup (index.tsx).
// The token is generated on the device and only its hash travels (myllo_create_share is idempotent
// for share id + hash), so «Copia link» works offline: the link opens once this entry replays.
// Keyed on `quote:<id>`: it replays after the finalizeQuote that records the revision it points to.
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { scheduleSync, withOfflineTransaction } from '../offline';
import { entityKey } from '../localStore';
import { sharesApi, type CreatedShare } from '../remote/shares';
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

const operation: OutboxOperation<SharePayload, CreatedShare> = {
  type: CREATE_SHARE,
  keys: payload => valid(payload) ? [`quote:${payload.quoteId}`] : null,
  run: payload => sharesApi.createShare({ revisionId: payload.revisionId, shareId: payload.shareId, tokenHash: payload.tokenHash }),
  ackStores: ['entities'],
  onAcknowledged(tx, payload, result) {
    const store = tx.objectStore('entities');
    const read = store.get([SHARE_KIND, payload.shareId]);
    read.onsuccess = () => {
      const row = read.result as { value?: Record<string, unknown> } | undefined;
      store.put({ ...(row ?? {}), kind: SHARE_KIND, id: payload.shareId, parent: payload.quoteId,
        value: { ...(row?.value ?? {}), ...payload, expiresAt: result.expiresAt, pending: false }, updatedAt: Date.now() });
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
