// Pluggable outbox operations (0.0.4, P0-B). `offline.ts` owns the durable
// queue, its ordering, retry and quarantine; this registry only answers "what
// does an entry of type T mean for this build?". Later packages add a kind by
// registering it from their own module (e.g. `outbox/catalogOps.ts`) instead
// of editing offline.ts. The module is pure: no IndexedDB, no network.
//
// Safety rules (see docs/adr/0002, addendum 0.0.4):
// - An entry whose type is not registered when the replay runs is kept and
//   quarantined, never dropped and never sent: the build that understands it
//   (e.g. after a rollback and a new deploy) will replay it.
// - `keys` names every record the operation reads or writes. Entries sharing a
//   key replay in queue order; a failing or unknown entry holds back later
//   entries with a common key. Return null for a malformed payload.
// - `payloadVersion` lets one operation evolve its payload: an entry stamped
//   with a newer version than this build registered is quarantined like an
//   unknown type. Bump it only for changes an older build must not replay.
// - Registration is first-come, exclusive: registering a type twice throws,
//   so two packages cannot silently fight over one name.

/** Stores an operation may write while its server acknowledgement is recorded. */
export const EXTENSION_ACK_STORES = ['entities', 'uploads', 'quote_index', 'blobs'] as const;
export type ExtensionAckStore = typeof EXTENSION_ACK_STORES[number];

/** A queue entry as stored (read-only view handed to an operation). */
export interface OutboxEntryView {
  readonly v?: number;
  readonly pv?: number;
  readonly type: string;
  readonly payload: unknown;
  readonly keys?: readonly string[];
  readonly ts: number;
  readonly attempts?: number;
  readonly base?: string;
  readonly overwrite?: true;
}

export interface OutboxRunContext {
  readonly userId: string;
  readonly entry: OutboxEntryView;
  /** Server revision observed by the built-in revision check (core record operations only). */
  readonly expectedRevision?: number;
}

export interface OutboxOperation<P = unknown, R = unknown> {
  /** Stable name persisted in IndexedDB. Never rename a shipped type. */
  readonly type: string;
  /** Dependency keys (`<kind>:<id>`); null when the payload is malformed. */
  keys(payload: P): readonly string[] | null;
  /** Send the operation. Throw the remote error unchanged: offline.ts classifies it (domain/syncRetry). */
  run(payload: P, context: OutboxRunContext): Promise<R>;
  /** Highest payload revision this build can replay (default 1). */
  readonly payloadVersion?: number;
  /** Extra stores written by `onAcknowledged`, in the same transaction that removes the entry. */
  readonly ackStores?: readonly ExtensionAckStore[];
  /** Local bookkeeping after the server accepted the operation (e.g. mark an entity synced). Synchronous IDB requests only. */
  onAcknowledged?(tx: IDBTransaction, payload: P, result: R): void;
  /** The record this operation edits, for "keep the server copy" (discarding a conflicting edit and later edits of it). */
  record?(payload: P): { kind: string; id: string } | null;
  /** Short user-facing label for blocked-operation lists (no PII beyond what the user typed as a title). */
  label?(payload: P): string | undefined;
}

const TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const operations = new Map<string, OutboxOperation>();

export class OutboxRegistryError extends Error {
  constructor(readonly code: 'OUTBOX_OPERATION_INVALID' | 'OUTBOX_OPERATION_DUPLICATE', message: string) {
    super(message);
    this.name = 'OutboxRegistryError';
  }
}

/** Register an operation kind. Throws on an invalid definition or a duplicate type. */
export function registerOperation<P, R>(operation: OutboxOperation<P, R>): void {
  if (!operation || typeof operation !== 'object') throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', 'Operation definition required');
  const { type, keys, run, payloadVersion, ackStores, onAcknowledged, record, label } = operation;
  if (typeof type !== 'string' || !TYPE_PATTERN.test(type)) throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `Invalid operation type: ${String(type)}`);
  if (typeof keys !== 'function' || typeof run !== 'function') throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `${type}: keys and run are required`);
  if (payloadVersion !== undefined && (!Number.isSafeInteger(payloadVersion) || payloadVersion < 1)) throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `${type}: payloadVersion must be a positive integer`);
  if (ackStores !== undefined && (!Array.isArray(ackStores) || ackStores.some(store => !(EXTENSION_ACK_STORES as readonly string[]).includes(store)))) {
    throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `${type}: ackStores may only name ${EXTENSION_ACK_STORES.join(', ')}`);
  }
  if (ackStores?.length && typeof onAcknowledged !== 'function') throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `${type}: ackStores without onAcknowledged`);
  for (const [name, fn] of [['onAcknowledged', onAcknowledged], ['record', record], ['label', label]] as const) {
    if (fn !== undefined && typeof fn !== 'function') throw new OutboxRegistryError('OUTBOX_OPERATION_INVALID', `${type}: ${name} must be a function`);
  }
  if (operations.has(type)) throw new OutboxRegistryError('OUTBOX_OPERATION_DUPLICATE', `Operation already registered: ${type}`);
  operations.set(type, Object.freeze({ ...operation, ...(ackStores ? { ackStores: Object.freeze([...ackStores]) } : {}) }) as OutboxOperation);
}

export function getOperation(type: unknown): OutboxOperation | undefined {
  return typeof type === 'string' ? operations.get(type) : undefined;
}

export function registeredOperationTypes(): string[] {
  return [...operations.keys()];
}

/** Validated dependency keys of a payload, or null (unknown type, malformed payload, or a throwing `keys`). */
export function operationKeys(type: unknown, payload: unknown): string[] | null {
  const operation = getOperation(type);
  if (!operation || !payload || typeof payload !== 'object') return null;
  let keys: readonly string[] | null;
  try { keys = operation.keys(payload); } catch { return null; }
  if (!Array.isArray(keys) || !keys.length || !keys.every(key => typeof key === 'string' && key.length > 0)) return null;
  return [...new Set(keys)];
}

/** Whether this build may replay an entry stamped with payload revision `pv` (absent = 1). */
export function supportsPayloadVersion(type: unknown, pv: unknown): boolean {
  const operation = getOperation(type);
  if (!operation) return false;
  if (pv === undefined) return true;
  return typeof pv === 'number' && Number.isSafeInteger(pv) && pv >= 1 && pv <= (operation.payloadVersion ?? 1);
}
