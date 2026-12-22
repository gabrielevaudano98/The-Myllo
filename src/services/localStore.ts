// Generic local persistence for 0.0.4 features (P0-B). Features keep small
// synced records in the IndexedDB `entities` store (key [kind, id]) and stage
// each change together with its outbox operation in ONE transaction, so the
// local copy and the pending upload can never disagree. Operation kinds are
// declared through src/services/outbox/registry.ts; this module does not send
// anything. Upload records (`uploads`) and the archive index (`quote_index`)
// get thin primitives; their policies belong to the feature packages.

import { blobHash, withOfflineTransaction } from './offline';

/** Kinds owned by the built-in stores; generic entities must use other names. */
const RESERVED_KINDS = new Set(['client', 'quote', 'settings']);
const KIND_PATTERN = /^[a-z][A-Za-z0-9_-]{0,47}$/;

export interface EntityRow<T = unknown> {
  kind: string;
  id: string;
  value: T;
  /** Optional owner (e.g. a customer id) for the [kind, parent] index. */
  parent?: string;
  /** Revision of the last copy known to be on the server. */
  synced?: string;
  updatedAt: number;
}

export interface OutboxOp { type: string; payload: unknown; extraKeys?: string[] }

function checkKind(kind: string) {
  if (typeof kind !== 'string' || !KIND_PATTERN.test(kind) || RESERVED_KINDS.has(kind)) throw new Error(`LOCAL_STORE_KIND_INVALID: ${String(kind)}`);
}
function checkId(id: string) {
  if (typeof id !== 'string' || !id) throw new Error('LOCAL_STORE_ID_INVALID');
}

/** Dependency key convention for generic entities: `<kind>:<id>`. */
export const entityKey = (kind: string, id: string) => `${kind}:${id}`;

export async function getEntity<T = unknown>(kind: string, id: string, userId: string): Promise<EntityRow<T> | null> {
  checkKind(kind); checkId(id);
  return withOfflineTransaction(userId, ['entities'], 'readonly', tx => {
    const out: { row: EntityRow<T> | null } = { row: null };
    const read = tx.objectStore('entities').get([kind, id]);
    read.onsuccess = () => { out.row = (read.result as EntityRow<T> | undefined) ?? null; };
    return out;
  }).then(out => out.row);
}

export async function listEntities<T = unknown>(kind: string, userId: string, options: { parent?: string } = {}): Promise<EntityRow<T>[]> {
  checkKind(kind);
  return withOfflineTransaction(userId, ['entities'], 'readonly', tx => {
    const out: { rows: EntityRow<T>[] } = { rows: [] };
    const store = tx.objectStore('entities');
    const read = options.parent === undefined
      ? store.index('by_kind').getAll(IDBKeyRange.only(kind))
      : store.index('by_kind_parent').getAll(IDBKeyRange.only([kind, options.parent]));
    read.onsuccess = () => { out.rows = read.result as EntityRow<T>[]; };
    return out;
  }).then(out => out.rows);
}

/**
 * Write an entity and queue its operation atomically. The previous `synced`
 * revision is kept beside the row. Rejects (writing nothing) if the operation
 * kind is not registered or its payload yields no dependency keys.
 */
export async function stageEntity<T>(entity: { kind: string; id: string; value: T; parent?: string }, op: OutboxOp, userId: string): Promise<void> {
  checkKind(entity.kind); checkId(entity.id);
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    const store = tx.objectStore('entities');
    // Validate and queue first: an unknown operation throws before any write.
    context.enqueue(op.type, op.payload, op.extraKeys);
    const previous = store.get([entity.kind, entity.id]);
    previous.onsuccess = () => {
      const synced = typeof previous.result?.synced === 'string' && previous.result.synced ? { synced: previous.result.synced } : {};
      const row: EntityRow<T> = { kind: entity.kind, id: entity.id, value: entity.value, ...(entity.parent !== undefined ? { parent: entity.parent } : {}), ...synced, updatedAt: Date.now() };
      store.put(row);
    };
  }, { records: true });
}

/** Remove an entity locally and queue its remote removal atomically. Blobs it referenced are swept if unused. */
export async function stageEntityRemoval(kind: string, id: string, op: OutboxOp, userId: string): Promise<void> {
  checkKind(kind); checkId(id);
  await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    context.enqueue(op.type, op.payload, op.extraKeys);
    tx.objectStore('entities').delete([kind, id]);
    context.sweep();
  }, { records: true });
}

/**
 * Store server copies of one kind. A row with a queued operation (any entry
 * whose keys include `<kind>:<id>`, including entries this build cannot
 * replay) keeps its local version. With `complete`, local rows of the kind
 * missing from `rows` are deleted, again except rows with queued work. If the
 * queue holds an entry with unreadable keys nothing is written (it might
 * touch any record). Returns whether the cache was written.
 */
export async function cacheEntities<T>(kind: string, rows: { id: string; value: T; parent?: string; synced?: string }[], userId: string, options: { complete?: boolean } = {}): Promise<boolean> {
  checkKind(kind);
  rows.forEach(row => checkId(row.id));
  const out = await withOfflineTransaction(userId, ['entities'], 'readwrite', (tx, context) => {
    const result = { written: false };
    context.readQueueKeys(allKeys => {
      if (allKeys.some(keys => keys === null)) return;
      const pending = new Set(allKeys.flat() as string[]);
      const store = tx.objectStore('entities');
      const now = Date.now();
      const incoming = new Set<string>();
      for (const row of rows) {
        incoming.add(row.id);
        if (pending.has(entityKey(kind, row.id))) continue;
        store.put({ kind, id: row.id, value: row.value, ...(row.parent !== undefined ? { parent: row.parent } : {}), ...(row.synced ? { synced: row.synced } : {}), updatedAt: now });
      }
      if (options.complete) {
        const cursor = store.index('by_kind').openCursor(IDBKeyRange.only(kind));
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) return;
          const id = (item.value as EntityRow).id;
          if (!incoming.has(id) && !pending.has(entityKey(kind, id))) item.delete();
          item.continue();
        };
      }
      result.written = true;
    });
    return result;
  }, { records: true });
  return out.written;
}

/** For `onAcknowledged` of a registered operation (declare ackStores: ['entities']): record the server revision on the row. */
export function markEntitySyncedInTx(tx: IDBTransaction, kind: string, id: string, synced: string) {
  const store = tx.objectStore('entities');
  const read = store.get([kind, id]);
  read.onsuccess = () => { if (read.result) store.put({ ...read.result, synced }); };
}

// ---- uploads ---------------------------------------------------------------
export type UploadStatus = 'pending' | 'uploading' | 'failed' | 'done';
export interface UploadRecord {
  id: string;
  status: UploadStatus;
  /** Content hash in the `blobs` store; bytes are kept there until the upload is finished. */
  blobRef: string;
  createdAt: number;
  attempts?: number;
  nextAttemptAt?: number;
  [meta: string]: unknown;
}

/** Store the bytes (once per content) and a pending upload record in one transaction. */
export async function stageUpload(upload: { id: string; dataUrl: string; [meta: string]: unknown }, userId: string): Promise<UploadRecord> {
  checkId(upload.id);
  if (typeof upload.dataUrl !== 'string' || !upload.dataUrl) throw new Error('LOCAL_STORE_UPLOAD_EMPTY');
  const { dataUrl, ...meta } = upload;
  const hash = await blobHash(dataUrl);
  const record: UploadRecord = { ...meta, id: upload.id, status: 'pending', blobRef: hash, createdAt: Date.now() };
  await withOfflineTransaction(userId, ['uploads', 'blobs'], 'readwrite', tx => {
    const blobs = tx.objectStore('blobs');
    const exists = blobs.count(hash);
    exists.onsuccess = () => { if (!exists.result) blobs.put({ hash, dataUrl, size: dataUrl.length }); };
    tx.objectStore('uploads').put(record);
  }, { records: true });
  return record;
}

export async function listUploads(userId: string, status?: UploadStatus): Promise<UploadRecord[]> {
  return withOfflineTransaction(userId, ['uploads'], 'readonly', tx => {
    const out: { rows: UploadRecord[] } = { rows: [] };
    const store = tx.objectStore('uploads');
    const read = status ? store.index('by_status').getAll(IDBKeyRange.only(status)) : store.getAll();
    read.onsuccess = () => { out.rows = read.result as UploadRecord[]; };
    return out;
  }).then(out => out.rows);
}

/** Patch an upload record (status, attempts...); `id` and `blobRef` cannot change. Returns false if it no longer exists. */
export async function updateUpload(id: string, patch: Partial<Omit<UploadRecord, 'id' | 'blobRef'>>, userId: string): Promise<boolean> {
  checkId(id);
  const out = await withOfflineTransaction(userId, ['uploads'], 'readwrite', tx => {
    const result = { found: false };
    const store = tx.objectStore('uploads');
    const read = store.get(id);
    read.onsuccess = () => {
      if (!read.result) return;
      result.found = true;
      store.put({ ...read.result, ...patch, id, blobRef: read.result.blobRef });
    };
    return result;
  });
  return out.found;
}

/** The server confirmed the object: drop the record; its bytes are deleted only if nothing else references them. */
export async function finishUpload(id: string, userId: string): Promise<void> {
  checkId(id);
  await withOfflineTransaction(userId, ['uploads'], 'readwrite', (tx, context) => {
    const store = tx.objectStore('uploads');
    const read = store.get(id);
    read.onsuccess = () => {
      if (!read.result) return;
      store.delete(id);
      context.sweep(new Set([String(read.result.blobRef)]));
    };
  }, { records: true });
}

// ---- quote_index -------------------------------------------------------------
export interface QuoteIndexRow { id: string; clientId?: string; updatedAt?: string | number; status?: string; [field: string]: unknown }

export async function readQuoteIndex(userId: string): Promise<QuoteIndexRow[]> {
  return withOfflineTransaction(userId, ['quote_index'], 'readonly', tx => {
    const out: { rows: QuoteIndexRow[] } = { rows: [] };
    const read = tx.objectStore('quote_index').getAll();
    read.onsuccess = () => { out.rows = read.result as QuoteIndexRow[]; };
    return out;
  }).then(out => out.rows);
}

/** Upsert index rows; with `replace`, rows not listed are removed (the index is a rebuildable cache). */
export async function writeQuoteIndex(rows: QuoteIndexRow[], userId: string, options: { replace?: boolean } = {}): Promise<void> {
  rows.forEach(row => checkId(row.id));
  await withOfflineTransaction(userId, ['quote_index'], 'readwrite', tx => {
    const store = tx.objectStore('quote_index');
    if (options.replace) store.clear();
    for (const row of rows) store.put(row);
  });
}
