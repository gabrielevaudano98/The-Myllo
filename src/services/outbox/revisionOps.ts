// Outbox operations for sent revisions and commercial state (#52, #56; ADR 0012 §7).
// Registered at startup (one import in index.tsx). Both depend on `quote:<id>`, so they replay
// after the createQuote/updateQuote entries of the same quote that were queued before them.
//
// - finalizeQuote: records what was sent (WhatsApp, link, PDF, «Segna come inviato», email).
//   It carries the snapshot taken when the document left the device and is never refused because
//   the server copy changed meanwhile: the server stores it with `diverged` (R-08).
// - transitionQuote: accept / reject / send / draft (state changed by hand, 0020) / archive / unarchive. It writes quote_status only, never
//   the quotes row, so queued edits of the same quote do not conflict with it (R-06).
// A server refusal (permission, transition no longer allowed) blocks the entry visibly; nothing is lost.
import { getOperation, registerOperation, type OutboxOperation } from './registry';
import { withOfflineTransaction } from '../offline';
import { entityKey } from '../localStore';
import { recordRevision, transitionQuote, type RecordedRevision, type TransitionResult } from '../remote/revisions';
import { buildRevision, isUuid, SEND_CHANNELS, type RevisionInput, type RevisionPayload, type SendChannel } from '../../domain/revisionSnapshot';
import { applyTransition, isRejectReason, TRANSITION_ACTIONS, type QuoteStatusRecord, type RejectReason, type TransitionAction } from '../../domain/quoteLifecycle';

export const FINALIZE_QUOTE = 'finalizeQuote';
export const TRANSITION_QUOTE = 'transitionQuote';
/** Local entity kinds (IndexedDB `entities`): the revision list and the state seen offline. */
export const REVISION_KIND = 'quoteRevision';
export const STATUS_KIND = 'quoteStatus';

export interface TransitionPayload {
  /** uuid generated on the device: idempotency key of the event on the server. */
  eventId: string;
  quoteId: string;
  action: TransitionAction;
  /** The last sent revision the user saw: accepting an older one is refused by the server. */
  revisionId?: string | null;
  reason?: RejectReason | null;
}

/** Local copy of a revision (no snapshots: they travel in the queue entry and live on the server). */
export interface LocalRevision {
  id: string;
  quoteId: string;
  revisionNo: number | null;
  channel: SendChannel;
  sentAt: string;
  printedRef: string;
  numberPending: boolean;
  netCents: number;
  grossCents: number | null;
  validUntil: string;
  diverged: boolean | null;
  /** Not yet confirmed by the server. */
  pending: boolean;
}

const quoteKey = (quoteId: unknown) => typeof quoteId === 'string' && quoteId ? `quote:${quoteId}` : null;

function validRevision(payload: RevisionPayload): boolean {
  return !!payload && isUuid(payload.id) && !!quoteKey(payload.quoteId) && SEND_CHANNELS.includes(payload.channel) &&
    typeof payload.printedRef === 'string' && !!payload.printedRef && !!payload.quoteSnapshot && typeof payload.quoteSnapshot === 'object' &&
    !!payload.totals && typeof payload.totals === 'object';
}
function validTransition(payload: TransitionPayload): boolean {
  return !!payload && isUuid(payload.eventId) && !!quoteKey(payload.quoteId) && TRANSITION_ACTIONS.includes(payload.action) &&
    (payload.revisionId == null || isUuid(payload.revisionId)) && (payload.reason == null || (payload.action === 'reject' && isRejectReason(payload.reason)));
}

function putMerged(tx: IDBTransaction, kind: string, id: string, patch: Record<string, unknown>, parent?: string) {
  const store = tx.objectStore('entities');
  const read = store.get([kind, id]);
  read.onsuccess = () => {
    const previous = read.result as { value?: Record<string, unknown> } | undefined;
    store.put({ ...(previous ?? {}), kind, id, value: { ...(previous?.value ?? {}), ...patch }, ...(parent ? { parent } : {}), synced: String(Date.now()), updatedAt: Date.now() });
  };
}

const finalizeOperation: OutboxOperation<RevisionPayload, RecordedRevision> = {
  type: FINALIZE_QUOTE,
  keys: payload => validRevision(payload) ? [quoteKey(payload.quoteId)!] : null,
  run: payload => recordRevision(payload),
  ackStores: ['entities'],
  onAcknowledged(tx, payload, result) {
    putMerged(tx, REVISION_KIND, payload.id, {
      revisionNo: result.revisionNo, diverged: result.diverged, numberPending: result.numberPending, sentAt: result.sentAt, pending: false,
    }, payload.quoteId);
  },
  record: payload => ({ kind: REVISION_KIND, id: payload.id }),
  label: () => 'Registrazione dell’invio',
};

const transitionOperation: OutboxOperation<TransitionPayload, TransitionResult> = {
  type: TRANSITION_QUOTE,
  keys: payload => validTransition(payload) ? [quoteKey(payload.quoteId)!] : null,
  run: payload => transitionQuote(payload),
  ackStores: ['entities'],
  onAcknowledged(tx, payload, result) {
    const { replayed: _replayed, ...state } = result;
    putMerged(tx, STATUS_KIND, payload.quoteId, { ...state, pending: false }, payload.quoteId);
  },
  record: payload => ({ kind: STATUS_KIND, id: payload.quoteId }),
  label: payload => ({ accept: 'Segna come accettato', reject: 'Segna come rifiutato', send: 'Segna come inviato', draft: 'Riporta a bozza', archive: 'Nascondi dall’elenco', unarchive: 'Mostra di nuovo nell’elenco' })[payload.action],
};

/** Idempotent: a second import (tests, HMR) does not register twice. */
export function registerRevisionOperations() {
  if (!getOperation(FINALIZE_QUOTE)) registerOperation(finalizeOperation);
  if (!getOperation(TRANSITION_QUOTE)) registerOperation(transitionOperation);
}
registerRevisionOperations();

/**
 * Record locally that a document left the device and queue its registration, atomically.
 * The state turns «Inviato» right away (optimistic); the server confirms the revision number later.
 */
export async function stageFinalizeQuote(input: RevisionInput, userId: string): Promise<{ payload: RevisionPayload; revision: LocalRevision }> {
  const payload = buildRevision(input);
  const revision: LocalRevision = {
    id: payload.id, quoteId: payload.quoteId, revisionNo: null, channel: payload.channel, sentAt: payload.sentAt, printedRef: payload.printedRef,
    numberPending: payload.numberPending, netCents: payload.totals.net, grossCents: payload.totals.gross, validUntil: payload.validUntil,
    diverged: null, pending: true,
  };
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    context.enqueue(FINALIZE_QUOTE, payload, [entityKey(REVISION_KIND, payload.id), entityKey(STATUS_KIND, payload.quoteId)]);
    const store = tx.objectStore('entities');
    store.put({ kind: REVISION_KIND, id: payload.id, value: revision, parent: payload.quoteId, updatedAt: Date.now() });
    const read = store.get([STATUS_KIND, payload.quoteId]);
    read.onsuccess = () => {
      const previous = read.result as { value?: QuoteStatusRecord; synced?: string } | undefined;
      const value: QuoteStatusRecord & { pending: true } = {
        ...(previous?.value ?? {}), quoteId: payload.quoteId, status: 'sent', validUntil: payload.validUntil, lastSentAt: payload.sentAt,
        lastSentRevisionId: payload.id, rejectReason: null, archivedAt: null, pending: true,
      };
      store.put({ kind: STATUS_KIND, id: payload.quoteId, value, parent: payload.quoteId, ...(previous?.synced ? { synced: previous.synced } : {}), updatedAt: Date.now() });
    };
  }, { records: true });
  return { payload, revision };
}

export class TransitionNotAllowedError extends Error {
  readonly code = 'QUOTE_TRANSITION_NOT_ALLOWED';
  constructor(readonly from: string, readonly action: TransitionAction) {
    super('Questo cambio di stato non è possibile');
    this.name = 'TransitionNotAllowedError';
  }
}

/** Apply an action locally (optimistic) and queue it, atomically. `current` is the state the user saw. */
export async function stageTransition(input: Omit<TransitionPayload, 'eventId'> & { eventId?: string }, current: QuoteStatusRecord | null, userId: string): Promise<{ payload: TransitionPayload; state: QuoteStatusRecord }> {
  const base: QuoteStatusRecord = current ?? { quoteId: input.quoteId, status: 'draft' };
  const next = applyTransition(base, input.action, { actor: userId, ...(input.reason ? { reason: input.reason } : {}) });
  if (!next) throw new TransitionNotAllowedError(base.status, input.action);
  const payload: TransitionPayload = {
    eventId: input.eventId ?? crypto.randomUUID(), quoteId: input.quoteId, action: input.action,
    revisionId: input.revisionId ?? (input.action === 'accept' || input.action === 'reject' ? base.lastSentRevisionId ?? null : null),
    reason: input.action === 'reject' ? input.reason ?? null : null,
  };
  if (!validTransition(payload)) throw new TransitionNotAllowedError(base.status, input.action);
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    context.enqueue(TRANSITION_QUOTE, payload, [entityKey(STATUS_KIND, payload.quoteId)]);
    const store = tx.objectStore('entities');
    const read = store.get([STATUS_KIND, payload.quoteId]);
    read.onsuccess = () => {
      const previous = read.result as { synced?: string } | undefined;
      store.put({ kind: STATUS_KIND, id: payload.quoteId, value: { ...next, pending: true }, parent: payload.quoteId, ...(previous?.synced ? { synced: previous.synced } : {}), updatedAt: Date.now() });
    };
  }, { records: true });
  return { payload, state: next };
}
