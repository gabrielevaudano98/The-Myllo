import type { Client, Quote } from '../../types';
// Lightweight IndexedDB helper + sync queue for offline-first support.
// Stores: clients, quotes, settings, queue, blobs + generic v3 stores (see DB_VERSION)
// Queue entries are objects: { id(auto), v: number, type: string, payload: any, keys: string[], ts: number }

import * as remoteDb from './db';
import { classifyBlobs, cleanupPlan, isQuotaError, QUOTA_MESSAGE, type CleanupCategory, type StorageClassification } from '../domain/storageUsage';
import { isCompleteArchive, type CompleteArchive } from './archiveContract';
import { backoffDelay, classifyRemoteError, CREATE_CONTENT_CONFLICT, isPermissionRefusal, permissionNotice, REVISION_CONFLICT, validRetryDeadline, withDeadline, type BlockReason, type RemoteFailure } from '../domain/syncRetry';
import { checkRevision, checkRevisionWith, clientRevision, quoteRevision, settingsRevision as settingsContentRevision } from '../domain/quoteRevision';
export { classifyRemoteError, backoffDelay } from '../domain/syncRetry';
import { userScope } from './workspaceScope';
import { QUOTE_SHELL } from '../domain/quoteIndex';
import { getOperation, operationKeys, registerOperation, supportsPayloadVersion, type OutboxOperation, type OutboxRunContext } from './outbox/registry';

const DB_NAME_PREFIX = 'the_myllo_offline_';
// v3 (0.0.4 platform, released alone as 0.0.3.1): one additive upgrade with the
// generic stores the whole milestone needs, so later features never bump it:
// - `entities`: any small synced record, key [kind, id], indexes by kind and
//   by [kind, parent] (catalog items, templates, sites, cached status...);
// - `uploads`: attachment upload queue, separate from the data outbox; bytes
//   stay in `blobs` until the server confirms the upload;
// - `quote_index`: light archive index (#58), the only store whose indexes
//   are known in advance.
// Existing stores and every pending queue entry are kept untouched.
const DB_VERSION = 3;
export const OFFLINE_DB_VERSION = DB_VERSION;
/** Stores this build needs; a newer database must contain at least these. */
export const OFFLINE_STORES = ['clients', 'quotes', 'settings', 'queue', 'blobs', 'entities', 'uploads', 'quote_index'] as const;
export type OfflineStore = typeof OFFLINE_STORES[number];
let activeUserScope = 'guest';
let scopeGeneration = 0;
let queueChannel: BroadcastChannel | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;
// An older tab must not resume writes once it has been asked to release its
// connection for a schema change. Reloading the app resets this in-memory gate.
const changedScopes = new Set<string>();

/** Additive schema upgrade: create what is missing, never delete or rewrite. */
function upgradeSchema(idb: IDBDatabase, tx: IDBTransaction | null) {
  if (!idb.objectStoreNames.contains('clients')) {
    idb.createObjectStore('clients', { keyPath: 'id' });
  }
  if (!idb.objectStoreNames.contains('quotes')) {
    const s = idb.createObjectStore('quotes', { keyPath: 'id' });
    try { s.createIndex('by_client', 'client_id', { unique: false }); } catch {}
  }
  if (!idb.objectStoreNames.contains('settings')) {
    idb.createObjectStore('settings', { keyPath: 'id' });
  }
  if (!idb.objectStoreNames.contains('queue')) {
    idb.createObjectStore('queue', { autoIncrement: true });
  }
  // Photo bytes live apart from quote metadata (#123), keyed by content hash.
  if (!idb.objectStoreNames.contains('blobs')) {
    idb.createObjectStore('blobs', { keyPath: 'hash' });
  }
  const ensureIndex = (store: IDBObjectStore, name: string, keyPath: string | string[]) => {
    if (!store.indexNames.contains(name)) store.createIndex(name, keyPath, { unique: false });
  };
  const storeOf = (name: string, options: IDBObjectStoreParameters) =>
    idb.objectStoreNames.contains(name) ? tx?.objectStore(name) ?? null : idb.createObjectStore(name, options);
  const entities = storeOf('entities', { keyPath: ['kind', 'id'] });
  if (entities) { ensureIndex(entities, 'by_kind', 'kind'); ensureIndex(entities, 'by_kind_parent', ['kind', 'parent']); }
  const uploads = storeOf('uploads', { keyPath: 'id' });
  if (uploads) { ensureIndex(uploads, 'by_status', 'status'); ensureIndex(uploads, 'by_blob', 'blobRef'); }
  const index = storeOf('quote_index', { keyPath: 'id' });
  if (index) { ensureIndex(index, 'by_client', 'clientId'); ensureIndex(index, 'by_updated', 'updatedAt'); ensureIndex(index, 'by_status', 'status'); }
}

const missingStores = (db: IDBDatabase) => OFFLINE_STORES.filter(name => !db.objectStoreNames.contains(name));

/**
 * Open the scoped database. A database already upgraded by a newer build
 * (VersionError: e.g. after a web rollback from 0.0.4.x to this build) is
 * opened at its current version instead, as long as it still has every store
 * this build uses: upgrades are additive by contract, so nothing this build
 * reads changed meaning, and queue entries it cannot interpret stay
 * quarantined. Builds before 0.0.3.1 lack this fallback (docs/adr/0002).
 */
function openRequest(name: string): Promise<{ db: IDBDatabase; abandoned: () => boolean }> {
  const attempt = (version?: number) => new Promise<{ db: IDBDatabase; abandoned: () => boolean }>((resolve, reject) => {
    let abandoned = false;
    const req = version === undefined ? indexedDB.open(name) : indexedDB.open(name, version);
    req.onupgradeneeded = (ev) => {
      const target = ev.target as IDBOpenDBRequest;
      upgradeSchema(target.result, target.transaction);
    };
    req.onsuccess = () => {
      // The caller already gave up (blocked): release the late connection.
      if (abandoned) { req.result.close(); return; }
      resolve({ db: req.result, abandoned: () => abandoned });
    };
    req.onerror = () => reject(req.error);
    // An open request cannot be cancelled. Close any eventual connection.
    req.onblocked = () => {
      abandoned = true;
      reject(new Error('OFFLINE_DB_BLOCKED'));
    };
  });
  return attempt(DB_VERSION).then(async opened => {
    // Same version but stores missing (a hand-patched or interrupted schema):
    // heal with one more additive upgrade rather than failing every transaction.
    if (!missingStores(opened.db).length) return opened;
    const version = opened.db.version;
    opened.db.close();
    return attempt(version + 1);
  }, async (error: unknown) => {
    if ((error as { name?: unknown } | null)?.name !== 'VersionError') throw error;
    const opened = await attempt();
    if (opened.db.version < DB_VERSION || missingStores(opened.db).length) {
      opened.db.close();
      throw error;
    }
    return opened;
  });
}

async function openDb(userId?: string | null): Promise<IDBDatabase> {
  const generation = scopeGeneration;
  const scope = userId ? userScope(userId) : activeUserScope;
  if (scope !== activeUserScope) throw new Error('OFFLINE_SCOPE_CHANGED');
  if (changedScopes.has(scope)) throw new Error('OFFLINE_DB_VERSION_CHANGED');
  let opening = dbPromise;
  if (!opening) {
    opening = openRequest(`${DB_NAME_PREFIX}${scope}`).then(({ db, abandoned }) => {
      if (abandoned()) { db.close(); throw new Error('OFFLINE_DB_BLOCKED'); }
      const invalidate = () => {
        const isCurrent = dbPromise === opening && activeUserScope === scope;
        // close() disallows new transactions immediately but lets existing
        // transactions finish; never delete the database to unblock an upgrade.
        db.close();
        if (isCurrent) dbPromise = null;
        return isCurrent;
      };
      db.onversionchange = (event) => {
        // A genuine upgrade or deletion request supersedes this tab's schema.
        // Preserve known durable work, including any transaction already active.
        if (event && (event.newVersion === null || event.newVersion > db.version)) changedScopes.add(scope);
        if (invalidate()) window.dispatchEvent(new Event('myllo:offline-versionchange'));
      };
      db.onclose = () => { invalidate(); };
      return db;
    });
    dbPromise = opening;
  }
  let database: IDBDatabase;
  try { database = await opening; }
  catch (error) {
    if (dbPromise === opening) dbPromise = null;
    throw error;
  }
  if (scope !== activeUserScope || generation !== scopeGeneration) throw new Error('OFFLINE_SCOPE_CHANGED');
  if (changedScopes.has(scope)) throw new Error('OFFLINE_DB_VERSION_CHANGED');
  if (dbPromise !== opening) throw new Error('OFFLINE_SCOPE_CHANGED');
  return database;
}

// Durable outbox format. `v` is the format revision that wrote the entry and
// `keys` names every record the operation reads or writes. An older build keeps
// (quarantines) any entry it cannot interpret, together with every later entry
// that shares one of its keys, and still replays independent work. An entry
// without readable keys conservatively holds back all work queued after it.
// Bump the version only for changes an older build must not try to replay.
export const QUEUE_FORMAT_VERSION = 1;
// Optional replay bookkeeping (#29), ignored by older builds and kept in the
// same record so no schema change is needed: `attempts`/`nextAttemptAt` for a
// transient failure waiting for its backoff, `blocked` for an operation the
// server rejected, retried only on explicit request.
type QueueEntry = {
  v?: number; type: string; payload: any; keys?: string[]; ts: number;
  // Payload revision of a registered (extension) operation; absent = 1.
  pv?: number;
  attempts?: number; nextAttemptAt?: number; retryAfterAt?: number; lastError?: string;
  blocked?: { reason: BlockReason; at: number; code?: string };
  // #30: revision of the server copy this edit or deletion was derived from
  // (quotes, customers, company settings). Replay refuses to overwrite or
  // delete a server copy that changed meanwhile.
  base?: string;
  // #29: explicit choice to overwrite a server record created by an earlier,
  // unconfirmed attempt whose content now differs (create entries only).
  overwrite?: true;
};
export { CREATE_CONTENT_CONFLICT, REVISION_CONFLICT };

// The record an operation writes, for revision checks and rebasing (#30).
type RecordKind = 'quote' | 'client' | 'settings';
type RecordRef = { kind: RecordKind; id: string; value: unknown };
function recordOf(type: string, payload: any): RecordRef | null {
  switch (type) {
    case 'createQuote': case 'updateQuote': return { kind: 'quote', id: payload.quote.id, value: payload.quote };
    case 'deleteQuote': case 'restoreQuote': case 'purgeQuote': return { kind: 'quote', id: payload.quoteId, value: null };
    case 'createClient': case 'updateClient': return { kind: 'client', id: payload.client.id, value: payload.client };
    case 'deleteClient': case 'restoreClient': case 'purgeClient': return { kind: 'client', id: payload.clientId, value: null };
    case 'upsertCompanySettings': return { kind: 'settings', id: 'main', value: payload.settings };
    default: return null;
  }
}
const revisionFor: Record<RecordKind, (value: unknown) => string | null> = { quote: quoteRevision, client: clientRevision, settings: settingsContentRevision };
const sameRecord = (a: { kind: string; id: string } | null, b: { kind: string; id: string } | null) => !!a && !!b && a.kind === b.kind && a.id === b.id;
// Operations implemented here; every other type is an extension from the registry.
const CORE_OPERATION_TYPES = new Set(['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings', 'restoreClient', 'restoreQuote', 'purgeClient', 'purgeQuote']);
/** Record identity for "keep the server copy": core records, or what an extension declares. */
function conflictRecordOf(type: string, payload: any): { kind: string; id: string } | null {
  if (CORE_OPERATION_TYPES.has(type)) return recordOf(type, payload);
  try {
    const record = getOperation(type)?.record?.(payload);
    return record && typeof record.kind === 'string' && typeof record.id === 'string' && record.kind && record.id ? { kind: `x:${record.kind}`, id: record.id } : null;
  } catch { return null; }
}
function safeLabel(type: string, payload: unknown): string | undefined {
  try {
    const label = getOperation(type)?.label?.(payload);
    return typeof label === 'string' && label ? label.slice(0, 120) : undefined;
  } catch { return undefined; }
}

function derivedKeys(type: string, payload: any): string[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const id = (value: unknown) => typeof value === 'string' && value ? value : null;
  const client = (value: unknown) => id(value) && `client:${value}`;
  const quote = (value: unknown) => id(value) && `quote:${value}`;
  let keys: (string | null | false)[];
  if (type === 'createClient' || type === 'updateClient') keys = [client(payload.client?.id)];
  else if (type === 'deleteClient' || type === 'restoreClient' || type === 'purgeClient') keys = [client(payload.clientId)];
  else if (type === 'createQuote') keys = [client(payload.clientId), quote(payload.quote?.id)];
  else if (type === 'updateQuote') keys = [quote(payload.quote?.id)];
  else if (type === 'deleteQuote' || type === 'purgeQuote') keys = [quote(payload.quoteId)];
  // A restored quote needs its customer live: ordered after the customer's operations.
  else if (type === 'restoreQuote') keys = [client(payload.clientId), quote(payload.quoteId)];
  else if (type === 'upsertCompanySettings') keys = ['settings'];
  // Any other kind comes from the operation registry (0.0.4 extensions).
  else return CORE_OPERATION_TYPES.has(type) ? null : operationKeys(type, payload);
  return keys.every(Boolean) ? keys as string[] : null;
}

function queueEntry(type: string, payload: any, extraKeys: string[] = []): QueueEntry {
  const keys = derivedKeys(type, payload);
  const pv = CORE_OPERATION_TYPES.has(type) ? undefined : getOperation(type)?.payloadVersion;
  return { v: QUEUE_FORMAT_VERSION, type, payload, ...(keys ? { keys: [...new Set([...keys, ...extraKeys])] } : {}), ts: Date.now(), ...(pv && pv > 1 ? { pv } : {}) };
}

// Dependency keys of a stored entry: as declared by the build that wrote it,
// otherwise derived for a legacy (unversioned) known entry, otherwise unknown.
function entryKeys(entry: QueueEntry | undefined): string[] | null {
  if (Array.isArray(entry?.keys) && entry.keys.length && entry.keys.every(key => typeof key === 'string' && key)) return entry.keys;
  return entry ? derivedKeys(entry.type, entry.payload) : null;
}

/** Whether this build can replay the entry exactly as it was written. */
function interpretable(entry: QueueEntry | undefined): entry is QueueEntry {
  if (!entry || typeof entry !== 'object') return false;
  const version = entry.v ?? 1;
  return Number.isSafeInteger(version) && version >= 1 && version <= QUEUE_FORMAT_VERSION &&
    supportsPayloadVersion(entry.type, entry.pv) && derivedKeys(entry.type, entry.payload) !== null;
}

// Basic helpers
async function changeUserScope(userId?: string, renew = false) {
  const nextScope = userId ? userScope(userId) : 'guest';
  if (nextScope === activeUserScope) {
    if (renew) {
      scopeGeneration++;
      clearTimeout(syncTimer);
      replayStatus = { state: 'idle', lastConfirmedAt: replayStatus.lastConfirmedAt };
      notifyQueue(false);
    }
    return;
  }
  const previous = dbPromise;
  dbPromise = null;
  activeUserScope = nextScope;
  scopeGeneration++;
  replayStatus = { state: 'idle', lastConfirmedAt: null };
  clearTimeout(syncTimer);
  queueChannel?.close();
  queueChannel = null;
  if (userId && typeof window.BroadcastChannel === 'function') {
    try {
      // Cross-tab messages are only invalidation signals; no queue contents or
      // credentials are shared. Receivers read their own active scoped IDB.
      const channel = new window.BroadcastChannel(`myllo:queue:${nextScope}`);
      queueChannel = channel;
      channel.onmessage = (event: MessageEvent) => {
        if (queueChannel !== channel) return;
        // #30: another tab of this account changed local documents; screens
        // reload their copy from this scope's IDB (never from the message).
        if (event?.data && typeof event.data === 'object' && event.data.kind === 'records') window.dispatchEvent(new Event('myllo:records-changed'));
        // #29: another tab changed the shared queue (e.g. a selective retry or
        // a conflict choice). A replay error shown here may be outdated: run a
        // fresh replay so this tab reports the queue as it is now.
        if (replayStatus.state === 'error' && (replayStatus.reason === 'blocked' || replayStatus.reason === 'remote')) scheduleSync(userId);
        notifyQueue(false);
      };
    } catch { /* Replay still uses the mandatory origin-wide lock. */ }
  }
  notifyQueue(false);
  if (previous) {
    try { (await previous).close(); } catch { /* ignore a failed open */ }
  }
}

// A hook instance owns a lease synchronously, including through the first
// asynchronous IDB open. Old cleanup must not release a newer same-user lease.
export function acquireUserScope(userId?: string) {
  const ready = changeUserScope(userId, true);
  return { generation: scopeGeneration, ready };
}
export function releaseUserScope(generation: number) {
  if (scopeGeneration !== generation) return Promise.resolve();
  return changeUserScope(undefined, true);
}
export const setUserScope = (userId?: string) => changeUserScope(userId);

export const initDB = async (userId?: string | null) => {
  await openDb(userId);
  // Reclaim blobs left unreferenced by an interrupted session; never fatal.
  await sweepBlobs(userId).catch(() => {});
};

// ---- Photo blobs (#123) -------------------------------------------------
// Quote records keep photo metadata plus `blobRef` (content hash); the image
// bytes are stored once in the 'blobs' store. Records holding inline dataUrl
// (written by earlier builds) are read as they are and migrated on next write.
type PhotoLike = { id?: string; dataUrl?: string; blobRef?: string; [key: string]: any };
const hashCache = new Map<string, string>();

async function hashDataUrl(dataUrl: string): Promise<string> {
  const cached = hashCache.get(dataUrl);
  if (cached) return cached;
  let hash: string;
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(dataUrl)));
    hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  } else {
    let h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (let i = 0; i < dataUrl.length; i++) {
      const c = dataUrl.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 + c, 2246822519) >>> 0;
    }
    hash = h1.toString(16) + h2.toString(16);
  }
  hash = `${dataUrl.length}-${hash}`;
  if (hashCache.size >= 64) hashCache.delete(hashCache.keys().next().value as string);
  hashCache.set(dataUrl, hash);
  return hash;
}

function photoLists(quote: any): PhotoLike[][] {
  const lists: PhotoLike[][] = [];
  for (const room of Array.isArray(quote?.rooms) ? quote.rooms : []) if (Array.isArray(room?.referencePhotos)) lists.push(room.referencePhotos);
  if (Array.isArray(quote?.renderingPhotos)) lists.push(quote.renderingPhotos);
  return lists;
}

/** Copy of the quote with photo bytes replaced by references, plus the bytes to store. */
async function externalizeQuote(quote: any): Promise<{ stored: any; blobs: Map<string, string> }> {
  const blobs = new Map<string, string>();
  if (!quote || typeof quote !== 'object') return { stored: quote, blobs };
  const convert = async (photos: any): Promise<any> => {
    if (!Array.isArray(photos)) return photos;
    return Promise.all(photos.map(async (photo: PhotoLike) => {
      if (!photo || typeof photo.dataUrl !== 'string' || !photo.dataUrl) return photo;
      const { dataUrl, ...rest } = photo;
      const hash = await hashDataUrl(dataUrl);
      blobs.set(hash, dataUrl);
      return { ...rest, blobRef: hash };
    }));
  };
  const stored: any = { ...quote };
  if (Array.isArray(quote.rooms)) {
    stored.rooms = await Promise.all(quote.rooms.map(async (room: any) =>
      room && Array.isArray(room.referencePhotos) ? { ...room, referencePhotos: await convert(room.referencePhotos) } : room));
  }
  if (Array.isArray(quote.renderingPhotos)) stored.renderingPhotos = await convert(quote.renderingPhotos);
  return { stored, blobs };
}

function referencedHashes(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach(item => referencedHashes(item, into));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'blobRef' && typeof item === 'string') into.add(item);
      else if (item && typeof item === 'object') referencedHashes(item, into);
    }
  }
  return into;
}

/** Store missing blobs inside the caller's transaction (existing content is not rewritten). */
function putBlobs(tx: IDBTransaction, blobs: Map<string, string>) {
  if (!blobs.size) return;
  const store = tx.objectStore('blobs');
  blobs.forEach((dataUrl, hash) => {
    const exists = store.count(hash);
    exists.onsuccess = () => { if (!exists.result) store.put({ hash, dataUrl, size: dataUrl.length }); };
  });
}

/** Fill photo dataUrl from the blob store; a missing blob leaves the reference and an empty dataUrl. */
function hydrateInTx(tx: IDBTransaction, quotes: any[], done: () => void) {
  const refs = new Map<string, PhotoLike[]>();
  for (const quote of quotes) for (const list of photoLists(quote)) for (const photo of list) {
    if (photo && typeof photo.blobRef === 'string' && !photo.dataUrl) (refs.get(photo.blobRef) ?? refs.set(photo.blobRef, []).get(photo.blobRef)!).push(photo);
  }
  if (!refs.size) return done();
  const store = tx.objectStore('blobs');
  let pending = refs.size;
  refs.forEach((photos, hash) => {
    const read = store.get(hash);
    read.onsuccess = () => {
      for (const photo of photos) {
        if (read.result?.dataUrl) { photo.dataUrl = read.result.dataUrl; delete photo.blobRef; }
        else photo.dataUrl = '';
      }
      if (--pending === 0) done();
    };
  });
}

/** Stores sweepInTx reads: every transaction that sweeps must include them. */
const SWEEP_STORES: OfflineStore[] = ['blobs', 'quotes', 'queue', 'settings', 'uploads', 'entities'];
const withSweep = (stores: OfflineStore[]) => [...new Set([...stores, ...SWEEP_STORES])];

/** Delete blobs no quote, queued operation, pending upload or entity references; skipped if the queue holds an entry this build cannot read. */
function sweepInTx(tx: IDBTransaction, candidates?: Set<string>) {
  if (candidates && !candidates.size) return;
  const blobs = tx.objectStore('blobs');
  const quotes = tx.objectStore('quotes').getAll();
  // Documents in the local trash (#50) keep their photos until restored or purged.
  const trash = tx.objectStore('settings').get(TRASH_ID);
  // v3: pending uploads and generic entities may reference blobs too.
  const uploads = tx.objectStore('uploads').getAll();
  const entities = tx.objectStore('entities').getAll();
  const queue = tx.objectStore('queue').getAll();
  const keys = candidates ? null : blobs.getAllKeys();
  // Requests complete in issue order, so the last one sees all results.
  (keys ?? queue).onsuccess = () => {
    if ((queue.result as QueueEntry[]).some(entry => !interpretable(entry))) return;
    const used = referencedHashes(quotes.result.map((row: any) => row.quote_data));
    referencedHashes(trash.result ?? null, used);
    referencedHashes(uploads.result, used);
    referencedHashes(entities.result, used);
    referencedHashes((queue.result as QueueEntry[]).map(entry => entry.payload), used);
    for (const hash of candidates ?? keys!.result) if (!used.has(String(hash))) blobs.delete(hash);
  };
}

export async function sweepBlobs(userId?: string | null) {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(SWEEP_STORES, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    sweepInTx(tx);
  });
}


/** Error shown when the device has no room left for a save; the original is kept as `cause`. */
export class StorageFullError extends Error {
  readonly code = 'OFFLINE_QUOTA_EXCEEDED';
  constructor(cause?: unknown) { super(QUOTA_MESSAGE); this.name = 'StorageFullError'; (this as any).cause = cause; }
}
const saveError = (error: unknown) => isQuotaError(error) ? new StorageFullError(error) : error;

export interface StorageReport { classification: StorageClassification; estimate: { usage?: number; quota?: number } | null }

/** Reads the three stores through plain requests so a write transaction stays active in the callback. */
function readStorageInput(tx: IDBTransaction, done: (input: StorageInputData) => void) {
  const blobs = tx.objectStore('blobs').getAll();
  const quotes = tx.objectStore('quotes').getAll();
  // Pending uploads and entities count as data only on this device (v3).
  const uploads = tx.objectStore('uploads').getAll();
  const entities = tx.objectStore('entities').getAll();
  const queue = tx.objectStore('queue').getAll();
  // Requests complete in issue order: the last one sees all results.
  queue.onsuccess = () => done({
    blobs: blobs.result.map((b: any) => ({ hash: String(b.hash), size: typeof b.size === 'number' ? b.size : String(b.dataUrl ?? '').length })),
    quotes: quotes.result.filter((row: any) => row?.id && row.quote_data).map((row: any) => ({ id: String(row.id), quote_data: row.quote_data })),
    queue: [...queue.result.map((entry: QueueEntry) => ({ payload: entry?.payload })),
      ...uploads.result.map((upload: unknown) => ({ payload: { upload } })),
      ...entities.result.map((entity: unknown) => ({ payload: { entity } }))],
    queueUnreadable: queue.result.some((entry: QueueEntry) => !interpretable(entry)),
  });
}
type StorageInputData = Parameters<typeof classifyBlobs>[0];

/** Local space report: browser estimate when available, plus what is rebuildable vs only on this device. */
export async function getStorageReport(userId?: string | null): Promise<StorageReport> {
  const idb = await openDb(userId);
  const input = await new Promise<StorageInputData>((resolve, reject) => {
    const tx = idb.transaction(['blobs', 'quotes', 'queue', 'uploads', 'entities'], 'readonly');
    tx.onabort = () => reject(tx.error);
    readStorageInput(tx, resolve);
  });
  let estimate: StorageReport['estimate'] = null;
  try { estimate = (await navigator.storage?.estimate?.()) ?? null; } catch { estimate = null; }
  return { classification: classifyBlobs(input), estimate };
}

/** Delete the chosen recoverable categories. Classification is recomputed inside the write transaction, so unsynced data is never touched. */
export async function cleanupStorage(categories: CleanupCategory[], userId?: string | null): Promise<{ count: number; bytes: number }> {
  const idb = await openDb(userId);
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(['blobs', 'quotes', 'queue', 'uploads', 'entities'], 'readwrite');
    let result = { count: 0, bytes: 0 };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
    readStorageInput(tx, input => {
      const plan = cleanupPlan(classifyBlobs(input), categories);
      const store = tx.objectStore('blobs');
      for (const hash of plan.hashes) store.delete(hash);
      result = { count: plan.count, bytes: plan.bytes };
    });
  });
}

// A durable per-account revision lives alongside (not inside) company settings.
// A new remote snapshot may start only with an empty committed queue and must
// present that same revision when it commits. The token is advanced even if
// another tab stages AND drains a change while the GET is being awaited.
const SNAPSHOT_TOKEN_ID = '__myllo_snapshot_token';
function readToken(row: { revision?: number } | undefined): number {
  if (row === undefined) return 0;
  const revision = row.revision;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
    throw new Error('OFFLINE_SNAPSHOT_TOKEN_INVALID');
  }
  return revision;
}
function advanceToken(tx: IDBTransaction) {
  const store = tx.objectStore('settings');
  const read = store.get(SNAPSHOT_TOKEN_ID);
  read.onsuccess = () => {
    try { store.put({ id: SNAPSHOT_TOKEN_ID, revision: readToken(read.result) + 1 }); }
    catch { tx.abort(); }
  };
}
export async function getSnapshotToken(userId: string): Promise<number | null> {
  const db = await openDb(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['settings', 'queue'], 'readonly');
    const count = tx.objectStore('queue').count();
    const read = tx.objectStore('settings').get(SNAPSHOT_TOKEN_ID);
    tx.oncomplete = () => {
      try { resolve(count.result ? null : readToken(read.result)); }
      catch (error) { reject(error); }
    };
    tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_SNAPSHOT_TOKEN_UNREADABLE'));
  });
}
function checkSnapshotToken(tx: IDBTransaction, expected: number, isCurrent: () => boolean, write: () => void) {
  const count = tx.objectStore('queue').count();
  count.onsuccess = () => {
    if (count.result || !isCurrent()) return;
    const read = tx.objectStore('settings').get(SNAPSHOT_TOKEN_ID);
    read.onsuccess = () => {
      try {
        if (readToken(read.result) === expected && isCurrent()) write();
      } catch { tx.abort(); }
    };
  };
}
function commitSnapshotToken(tx: IDBTransaction, expected: number) {
  tx.objectStore('settings').put({ id: SNAPSHOT_TOKEN_ID, revision: expected + 1 });
}

// Clients / Quotes / Settings helpers
export const getAllClientsWithQuotes = async (userId?: string | null): Promise<any[]> => {
  const idb = await openDb(userId);
  return new Promise<any[]>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes', 'blobs'], 'readonly');
    const clientsStore = tx.objectStore('clients');
    const quotesStore = tx.objectStore('quotes');

    const clientsReq = clientsStore.getAll();
    const quotesReq = quotesStore.getAll();

    clientsReq.onerror = () => reject(clientsReq.error);
    quotesReq.onerror = () => reject(quotesReq.error);

    clientsReq.onsuccess = () => {
      quotesReq.onsuccess = () => {
        const clients = clientsReq.result || [];
        const quotes = quotesReq.result || [];
        const byClient: Record<string, any[]> = {};
        quotes.forEach((q: any) => {
          const cid = q.client_id;
          if (!byClient[cid]) byClient[cid] = [];
          byClient[cid].push(q.quote_data);
        });

        const finish = () => { const result = clients.map((c: any) => ({
          info: {
            id: c.id,
            name: c.name || '',
            address: c.address || '',
            city: c.city || '',
            zip: c.zip || '',
            province: c.province || '',
            taxId: c.taxId ?? c.tax_id ?? '',
            email: c.email || '',
            phone: c.phone || '',
            createdAt: c.createdAt || c.created_at || new Date().toISOString(),
            pdfLanguage: c.pdfLanguage ?? c.pdf_language ?? 'it'
          },
          quotes: (byClient[c.id] || []).map((q: any) => q || { id: undefined, date: '', rooms: [], discount: 0, totalCost: 0 })
        }));
        resolve(result); };
        hydrateInTx(tx, quotes.map((q: any) => q.quote_data), finish);
      };
    };
  });
};

export const saveClient = async (client: any, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('clients');
    store.put(client);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Keep the customer mutation and its future upload in the same transaction.
export const stageClient = (client: import('../../types').ClientInfo, operation: 'createClient' | 'updateClient', userId: string) =>
  stageClientBatch([{ client, operation }], userId);

/** Many customers at once (#65 import): every row and its queue entry commit together, or none. */
export async function stageClientBatch(changes: { client: import('../../types').ClientInfo; operation: 'createClient' | 'updateClient' }[], userId: string) {
  if (!changes.length) return;
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(true, true); resolve(); };
    tx.onabort = () => reject(saveError(tx.error));
    try {
      // Keep the revision of the last server copy beside the record (#30);
      // an update records it as the base it was derived from.
      const clients = tx.objectStore('clients');
      for (const { client, operation } of changes) {
        const previous = clients.get(client.id);
        previous.onsuccess = () => {
          const synced = syncedOf(previous.result).synced;
          clients.put(synced ? { ...client, synced } : client);
          const entry = queueEntry(operation, { client });
          if (synced && operation === 'updateClient') entry.base = synced;
          tx.objectStore('queue').add(entry);
        };
      }
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

const deleteClientRecords = async (clientId: string, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes', 'settings'], 'readwrite');
    advanceToken(tx);
    const clientsStore = tx.objectStore('clients');
    const quotesStore = tx.objectStore('quotes');
    clientsStore.delete(clientId);
    // delete related quotes by index
    try {
      const idx = quotesStore.index('by_client');
      const range = IDBKeyRange.only(clientId);
      const cursorReq = idx.openCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        quotesStore.delete(cursor.primaryKey);
        cursor.continue();
      };
    } catch {
      // fallback: full scan
      const getAllReq = quotesStore.getAll();
      getAllReq.onsuccess = () => {
        (getAllReq.result || []).forEach((q: any) => {
          if (q.client_id === clientId) quotesStore.delete(q.id);
        });
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Delete the local snapshot and enqueue the remote deletion atomically.
async function stageDeleteClientRecords(clientId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(true, true); resolve(); };
    tx.onabort = () => reject(tx.error ?? new Error('Eliminazione annullata'));
    try {
      const clients = tx.objectStore('clients');
      const previous = clients.get(clientId);
      const toTrash = serverKeepsTrash();
      const quoteRows: any[] = [];
      previous.onsuccess = () => {
        const entry = queueEntry('deleteClient', { clientId });
        const synced = syncedOf(previous.result).synced;
        if (synced) entry.base = synced;
        clients.delete(clientId);
        tx.objectStore('queue').add(entry);
      };
      const quotes = tx.objectStore('quotes');
      const request = quotes.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          // #50: the server keeps it in "Eliminati"; so does this device, in
          // the same transaction, so the trash view works offline too.
          if (toTrash && previous.result) updateTrashInTx(tx, trash => ({
            ...trash,
            clients: [{ row: previous.result, quotes: quoteRows, deletedAt: new Date().toISOString() }, ...trash.clients.filter(c => c.row.id !== clientId)],
          }));
          return;
        }
        if (cursor.value.client_id === clientId) { quoteRows.push(cursor.value); cursor.delete(); }
        cursor.continue();
      };
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

// Local quote rows may carry `synced`: the revision of the last copy known to
// be on the server (archive snapshot or acknowledged upload). It lives beside
// quote_data, so documents and older builds are unaffected.
function syncedOf(row: { synced?: unknown } | undefined): { synced?: string } {
  return typeof row?.synced === 'string' && row.synced ? { synced: row.synced } : {};
}

/** Raised by stageQuote when the stored copy changed after the editor loaded it (#30). */
export class QuoteConflictError extends Error {
  readonly code = 'OFFLINE_QUOTE_CONFLICT';
  constructor(readonly quoteId: string, readonly current: string | null, readonly deleted: boolean) {
    super(deleted ? 'Il preventivo è stato eliminato in un’altra scheda.' : 'Il preventivo è stato modificato in un’altra scheda.');
    this.name = 'QuoteConflictError';
  }
}

/** Raised by stageNewQuote when the customer no longer exists on this device (#50). */
export class ClientMissingError extends Error {
  readonly code = 'OFFLINE_CLIENT_MISSING';
  constructor(readonly clientId: string) {
    super('Il cliente è stato eliminato in un’altra scheda.');
    this.name = 'ClientMissingError';
  }
}

/** Revision of the copy stored on this device, or null when the quote is not stored. */
export async function getStoredQuoteRevision(quoteId: string, userId: string): Promise<string | null> {
  const db = await openDb(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('quotes', 'readonly');
    const read = tx.objectStore('quotes').get(quoteId);
    tx.oncomplete = () => resolve(read.result ? quoteRevision(read.result.quote_data) : null);
    tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_QUOTE_UNREADABLE'));
  });
}

export const saveQuote = async (clientId: string, quote: any, userId?: string | null) => {
  const { stored, blobs } = await externalizeQuote(quote);
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(withSweep(['quotes', 'settings', 'blobs', 'queue']), 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('quotes');
    putBlobs(tx, blobs);
    const previous = store.get(quote.id);
    previous.onsuccess = () => {
      store.put({ id: quote.id, client_id: clientId, quote_data: stored, ...syncedOf(previous.result) });
      sweepInTx(tx, referencedHashes(previous.result?.quote_data));
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(saveError(tx.error));
    tx.onabort = () => reject(saveError(tx.error));
  });
};

export async function stageNewQuote(clientId: string, quote: Quote, userId: string) {
  const { stored, blobs } = await externalizeQuote(quote);
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings', 'blobs'], 'readwrite');
    let orphan = false;
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(true, true); resolve(); };
    tx.onabort = () => reject(orphan ? new ClientMissingError(clientId) : saveError(tx.error));
    try {
      putBlobs(tx, blobs);
      // #50: a customer deleted in another tab must not gain a child. The
      // check and the write share this transaction, so no orphan can slip in.
      const owner = tx.objectStore('clients').get(clientId);
      owner.onsuccess = () => {
        if (!owner.result) { orphan = true; tx.abort(); return; }
        tx.objectStore('quotes').put({ id: quote.id, client_id: clientId, quote_data: stored });
        tx.objectStore('queue').add(queueEntry('createQuote', { clientId, quote: stored }));
      };
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

const deleteQuoteRecord = async (quoteId: string, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['quotes', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('quotes');
    store.delete(quoteId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

async function stageDeleteQuoteRecord(quoteId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(true, true); resolve(); };
    tx.onabort = () => reject(tx.error ?? new Error('Eliminazione annullata'));
    try {
      const quotes = tx.objectStore('quotes');
      const previous = quotes.get(quoteId);
      const toTrash = serverKeepsTrash();
      previous.onsuccess = () => {
        // #30: a deletion based on a copy changed elsewhere is not replayed blindly.
        const entry = queueEntry('deleteQuote', { quoteId });
        const synced = syncedOf(previous.result).synced;
        if (synced) entry.base = synced;
        quotes.delete(quoteId);
        tx.objectStore('queue').add(entry);
        if (toTrash && previous.result) {
          const owner = tx.objectStore('clients').get(previous.result.client_id);
          owner.onsuccess = () => updateTrashInTx(tx, trash => ({
            ...trash,
            quotes: [{ row: previous.result, clientName: owner.result?.name || '', deletedAt: new Date().toISOString() }, ...trash.quotes.filter(q => q.row.id !== quoteId)],
          }));
        }
      };
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

export const getSettings = async (userId?: string | null): Promise<any> => {
  const idb = await openDb(userId);
  return new Promise<any>((resolve, reject) => {
    const tx = idb.transaction('settings', 'readonly');
    const store = tx.objectStore('settings');
    const req = store.get('main');
    req.onsuccess = () => resolve(req.result ? req.result.data : null);
    req.onerror = () => reject(req.error);
  });
};

export const saveSettings = async (data: any, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('settings', 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('settings');
    store.put({ id: 'main', data });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

let settingsRevision = 0;
export const getSettingsRevision = () => settingsRevision;

export async function stageSettings(settings: import('../../types').CompanySettings, userId: string) {
  settingsRevision++;
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['settings', 'queue'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error ?? new Error('Salvataggio annullato'));
    try {
      const store = tx.objectStore('settings');
      const previous = store.get('main');
      previous.onsuccess = () => {
        const synced = syncedOf(previous.result).synced;
        store.put({ id: 'main', data: settings, ...(synced ? { synced } : {}) });
        const entry = queueEntry('upsertCompanySettings', { settings });
        if (synced) entry.base = synced;
        tx.objectStore('queue').add(entry);
      };
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

// Check and write in one transaction so a concurrent staged edit cannot be overwritten.
export async function cacheSettingsIfQueueEmpty(settings: import('../../types').CompanySettings, userId: string, revision: number, expectedToken: number, isCurrent = () => true) {
  const db = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(['settings', 'queue'], 'readwrite');
    let saved = false;
    checkSnapshotToken(tx, expectedToken, () => isCurrent() && revision === settingsRevision, () => {
      // The server's copy: remember its revision (#30).
      const synced = settingsContentRevision(settings);
      tx.objectStore('settings').put({ id: 'main', data: settings, ...(synced ? { synced } : {}) });
      commitSnapshotToken(tx, expectedToken);
      saved = true;
    });
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => reject(tx.error ?? new Error('Aggiornamento locale annullato'));
  });
}

// Replace entire clients + quotes stores with remote authoritative copy.
// Only a snapshot satisfying the completeness contract (archiveSnapshot.ts)
// may delete local rows: a partial or unproven list is rejected before any
// transaction, so the last valid local copy stays intact. The verified
// manifest is checkpointed in the same atomic transaction as the replacement.
// Keep local-only photo data for matching references.
export const ARCHIVE_CHECKPOINT_ID = '__myllo_archive_checkpoint';
const replaceRecords = async (archive: CompleteArchive, userId: string, isCurrent: () => boolean, expectedToken: number) => {
  if (!isCompleteArchive(archive)) throw new Error('OFFLINE_SNAPSHOT_INCOMPLETE');
  const remoteClients: Client[] = archive.clients;
  // #58a: an archive read through the index keeps the current local documents
  // untouched (`kept`), never stores a shell, and replaces the local index.
  const indexed = archive as CompleteArchive & { index?: Record<string, unknown>[]; kept?: ReadonlySet<string> };
  const kept = Array.isArray(indexed.index) && indexed.kept instanceof Set ? indexed.kept : null;
  const idb = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes', 'queue', 'settings', 'quote_index'], 'readwrite');
    const clients = tx.objectStore('clients');
    const quotes = tx.objectStore('quotes');
    let replaced = false;
    tx.oncomplete = () => resolve(replaced);
    tx.onabort = () => reject(tx.error ?? new Error('Aggiornamento locale annullato'));
    checkSnapshotToken(tx, expectedToken, isCurrent, () => {
      const read = quotes.getAll();
      read.onsuccess = () => {
        if (!isCurrent()) return;
        try {
          const cache = new Map<string, Quote>(read.result.map(row => [row.id, row.quote_data]));
          clients.clear();
          if (kept) { for (const row of read.result) if (!kept.has(row.id)) quotes.delete(row.id); }
          else quotes.clear();
          // A full read stores every document: the previous index (and its shells) is obsolete.
          const index = tx.objectStore('quote_index');
          index.clear();
          if (kept) for (const entry of indexed.index!) index.put(entry);
          for (const {info, quotes: documents} of remoteClients) {
            const clientSynced = clientRevision(info);
            clients.put(clientSynced ? { ...info, synced: clientSynced } : info);
            for (const q of documents) {
              if ((q as unknown as Record<string, unknown>)?.[QUOTE_SHELL] === true || kept?.has(q.id)) continue;
              const previous = cache.get(q.id);
              for (const room of q.rooms ?? []) {
                if (!room.referencePhotos?.length) continue;
                const saved = previous?.rooms?.find(r => r.id === room.id)?.referencePhotos;
                for (const photo of room.referencePhotos) {
                  const local = saved?.find(p => p.id === photo.id) as any;
                  if (!photo.dataUrl && local?.dataUrl) photo.dataUrl = local.dataUrl;
                  else if (!photo.dataUrl && local?.blobRef) (photo as any).blobRef = local.blobRef;
                }
              }
              // #61: renderings on the private storage come back without bytes; keep the local ones.
              for (const photo of (q.renderingPhotos ?? []) as any[]) {
                if (!photo.attachmentId || photo.dataUrl) continue;
                const local = previous?.renderingPhotos?.find(p => p.id === photo.id) as any;
                if (local?.dataUrl) photo.dataUrl = local.dataUrl;
                else if (local?.blobRef) photo.blobRef = local.blobRef;
              }
              // The archive copy is the server's: remember its revision (#30).
              const synced = quoteRevision(q);
              quotes.put({id: q.id, client_id: info.id, quote_data: q, ...(synced ? { synced } : {})});
            }
          }
          tx.objectStore('settings').put({ id: ARCHIVE_CHECKPOINT_ID, at: Date.now(), clients: archive.counts.clients, quotes: archive.counts.quotes });
          commitSnapshotToken(tx, expectedToken);
          replaced = true;
          tx.addEventListener('complete', () => notifyQueue(true, true));
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  });
};

// Deleting records may orphan photo blobs; collect them once the delete committed.
export const deleteClient = async (clientId: string, userId?: string | null) => { await deleteClientRecords(clientId, userId); await sweepBlobs(userId).catch(() => {}); };
export const deleteQuote = async (quoteId: string, userId?: string | null) => { await deleteQuoteRecord(quoteId, userId); await sweepBlobs(userId).catch(() => {}); };
export async function stageDeleteClient(clientId: string, userId: string) { await stageDeleteClientRecords(clientId, userId); await sweepBlobs(userId).catch(() => {}); }
export async function stageDeleteQuote(quoteId: string, userId: string) { await stageDeleteQuoteRecord(quoteId, userId); await sweepBlobs(userId).catch(() => {}); }


// ---------------------------------------------------------------------------
// Local copy of "Eliminati" (#50). Kept as one record of the settings store
// (no IndexedDB schema change): raw local rows, so a restore puts back exactly
// what was deleted (photos included). Written only in the same transaction as
// the queue entries that move items in or out, so the view, the outbox and
// the archive never disagree. Filled only when the server is known to keep a
// trash (migration 0003); on the baseline schema deletions stay final.
// ---------------------------------------------------------------------------
export const TRASH_ID = '__myllo_trash';
type TrashRow = { id: string; client_id?: string; quote_data?: Quote; synced?: string; [key: string]: unknown };
type LocalTrash = {
  clients: { row: TrashRow; quotes: TrashRow[]; deletedAt: string }[];
  quotes: { row: TrashRow; clientName: string; deletedAt: string }[];
};
const TRASH_TYPES = new Set(['deleteClient', 'deleteQuote', 'restoreClient', 'restoreQuote', 'purgeClient', 'purgeQuote']);

/** Whether deletions land in a recoverable server trash, as far as this device knows. */
export function serverKeepsTrash(): boolean {
  try { return remoteDb.knownServerFeatures?.()?.trash === true; } catch { return false; }
}

function readTrash(value: unknown): LocalTrash {
  const record = value as Partial<LocalTrash> | undefined;
  return {
    clients: Array.isArray(record?.clients) ? record!.clients.filter(c => c && typeof c.row?.id === 'string') : [],
    quotes: Array.isArray(record?.quotes) ? record!.quotes.filter(q => q && typeof q.row?.id === 'string') : [],
  };
}

function updateTrashInTx(tx: IDBTransaction, change: (trash: LocalTrash) => LocalTrash) {
  const store = tx.objectStore('settings');
  const read = store.get(TRASH_ID);
  read.onsuccess = () => store.put({ id: TRASH_ID, ...change(readTrash(read.result)) });
}

export class TrashItemMissingError extends Error {
  constructor() { super('Elemento non più presente negli Eliminati.'); this.name = 'TrashItemMissingError'; }
}

/** What the trash view shows. */
export interface TrashView {
  clients: { info: import('../../types').ClientInfo; quotes: Quote[]; deletedAt: string }[];
  quotes: { clientId: string; clientName: string; quote: Quote; deletedAt: string }[];
}

export async function getTrash(userId: string): Promise<TrashView> {
  const db = await openDb(userId);
  return new Promise<TrashView>((resolve, reject) => {
    const tx = db.transaction('settings', 'readonly');
    const read = tx.objectStore('settings').get(TRASH_ID);
    tx.oncomplete = () => {
      const trash = readTrash(read.result);
      resolve({
        clients: trash.clients.map(c => {
          const { synced: _synced, ...info } = c.row;
          return { info: info as unknown as import('../../types').ClientInfo, quotes: c.quotes.map(q => q.quote_data as Quote).filter(Boolean), deletedAt: c.deletedAt };
        }),
        quotes: trash.quotes.map(q => ({ clientId: String(q.row.client_id ?? ''), clientName: q.clientName, quote: q.row.quote_data as Quote, deletedAt: q.deletedAt })).filter(q => q.quote),
      });
    };
    tx.onabort = () => reject(tx.error);
  });
}

/** Delete (cancel) queued, not yet acknowledged deletions of this record: restoring makes them moot. */
function cancelQueuedDeletes(queue: IDBObjectStore, type: 'deleteClient' | 'deleteQuote', id: string) {
  const cursor = queue.openCursor();
  cursor.onsuccess = () => {
    const item = cursor.result;
    if (!item) return;
    const entry = item.value as QueueEntry;
    if (interpretable(entry) && entry.type === type && (type === 'deleteClient' ? entry.payload.clientId : entry.payload.quoteId) === id) item.delete();
    item.continue();
  };
}

/**
 * Restore a customer (with the quotes deleted with it) from the trash: local
 * rows back, queued deletion cancelled, `restoreClient` queued, atomically.
 * The restore is queued even after cancelling: idempotent on the server, and
 * it covers a deletion that was already in flight.
 */
export async function stageRestoreClient(clientId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    let missing = false;
    tx.oncomplete = () => { notifyQueue(true, true); window.dispatchEvent(new Event('myllo:records-changed')); resolve(); };
    tx.onabort = () => reject(missing ? new TrashItemMissingError() : saveError(tx.error));
    const settings = tx.objectStore('settings');
    const read = settings.get(TRASH_ID);
    read.onsuccess = () => {
      const trash = readTrash(read.result);
      const item = trash.clients.find(c => c.row.id === clientId);
      if (!item) { missing = true; tx.abort(); return; }
      advanceToken(tx);
      tx.objectStore('clients').put(item.row);
      for (const row of item.quotes) tx.objectStore('quotes').put(row);
      settings.put({ id: TRASH_ID, ...trash, clients: trash.clients.filter(c => c !== item) });
      const queue = tx.objectStore('queue');
      cancelQueuedDeletes(queue, 'deleteClient', clientId);
      queue.add(queueEntry('restoreClient', { clientId }));
    };
  });
}

/** Restore one quote. Its customer must be live on this device (else ClientMissingError). */
export async function stageRestoreQuote(quoteId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    let failure: Error | null = null;
    tx.oncomplete = () => { notifyQueue(true, true); window.dispatchEvent(new Event('myllo:records-changed')); resolve(); };
    tx.onabort = () => reject(failure ?? saveError(tx.error));
    const settings = tx.objectStore('settings');
    const read = settings.get(TRASH_ID);
    read.onsuccess = () => {
      const trash = readTrash(read.result);
      const item = trash.quotes.find(q => q.row.id === quoteId);
      if (!item) { failure = new TrashItemMissingError(); tx.abort(); return; }
      const clientId = String(item.row.client_id ?? '');
      const owner = tx.objectStore('clients').get(clientId);
      owner.onsuccess = () => {
        if (!owner.result) { failure = new ClientMissingError(clientId); tx.abort(); return; }
        advanceToken(tx);
        tx.objectStore('quotes').put(item.row);
        settings.put({ id: TRASH_ID, ...trash, quotes: trash.quotes.filter(q => q !== item) });
        const queue = tx.objectStore('queue');
        cancelQueuedDeletes(queue, 'deleteQuote', quoteId);
        queue.add(queueEntry('restoreQuote', { quoteId, clientId }));
      };
    };
  });
}

/**
 * Permanent deletion from the trash (single items or "Svuota"): removed from
 * the local trash and `purgeClient`/`purgeQuote` queued in one transaction.
 * A still queued deletion stays first in order (delete, then purge).
 */
export async function stagePurge(items: { clients?: string[]; quotes?: string[] }, userId: string) {
  const clients = new Set(items.clients ?? []);
  const quotes = new Set(items.quotes ?? []);
  const db = await openDb(userId);
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction(withSweep(['clients', 'quotes', 'queue', 'settings', 'blobs']), 'readwrite');
    let count = 0;
    tx.oncomplete = () => { notifyQueue(true, true); resolve(count); };
    tx.onabort = () => reject(saveError(tx.error));
    const settings = tx.objectStore('settings');
    const read = settings.get(TRASH_ID);
    read.onsuccess = () => {
      const trash = readTrash(read.result);
      const queue = tx.objectStore('queue');
      const keepClients = trash.clients.filter(c => {
        if (!clients.has(c.row.id)) return true;
        queue.add(queueEntry('purgeClient', { clientId: c.row.id }));
        count++;
        return false;
      });
      const keepQuotes = trash.quotes.filter(q => {
        if (!quotes.has(q.row.id)) return true;
        queue.add(queueEntry('purgeQuote', { quoteId: q.row.id }));
        count++;
        return false;
      });
      if (!count) return;
      advanceToken(tx);
      settings.put({ id: TRASH_ID, clients: keepClients, quotes: keepQuotes });
      // Photos only the purged documents used are no longer needed.
      sweepInTx(tx);
    };
  });
}

/**
 * Replace the local trash with the server's (fetched by the trash view). Only
 * when no trash operation is queued, so a pending delete, restore or purge is
 * never undone by an older server answer. Local rows are kept for items the
 * server still lists (they carry the photo bytes the server never had).
 */
export async function replaceTrash(server: { clients: { info: import('../../types').ClientInfo; quotes: Quote[]; deletedAt: string }[]; quotes: { clientId: string; quote: Quote; deletedAt: string }[] }, userId: string): Promise<boolean> {
  const db = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(['clients', 'queue', 'settings'], 'readwrite');
    let replaced = false;
    tx.oncomplete = () => { if (replaced) notifyQueue(false); resolve(replaced); };
    tx.onabort = () => reject(saveError(tx.error));
    const queued = tx.objectStore('queue').getAll();
    const local = tx.objectStore('settings').get(TRASH_ID);
    const liveClients = tx.objectStore('clients').getAll();
    liveClients.onsuccess = () => {
      if ((queued.result as QueueEntry[]).some(entry => !interpretable(entry) || TRASH_TYPES.has(entry.type))) return;
      const previous = readTrash(local.result);
      const localQuotes = new Map<string, TrashRow>();
      for (const c of previous.clients) for (const q of c.quotes) localQuotes.set(q.id, q);
      for (const q of previous.quotes) localQuotes.set(q.row.id, q.row);
      const quoteRow = (clientId: string, quote: Quote): TrashRow => localQuotes.get(quote.id) ?? { id: quote.id, client_id: clientId, quote_data: quote };
      const names = new Map<string, string>([
        ...(liveClients.result as any[]).map(c => [c.id, c.name || ''] as [string, string]),
        ...server.clients.map(c => [c.info.id, c.info.name] as [string, string]),
      ]);
      tx.objectStore('settings').put({
        id: TRASH_ID,
        clients: server.clients.map(c => ({ row: { ...c.info } as unknown as TrashRow, quotes: c.quotes.map(q => quoteRow(c.info.id, q)), deletedAt: c.deletedAt })),
        quotes: server.quotes.map(q => ({ row: quoteRow(q.clientId, q.quote), clientName: names.get(q.clientId) ?? '', deletedAt: q.deletedAt })),
      });
      replaced = true;
    };
  });
}

/** True when a delete, restore or purge is still queued (the server trash may not reflect it yet). */
export async function hasPendingTrashOperations(userId: string): Promise<boolean> {
  const entries = await peekQueue(userId, false);
  return entries.some(({ value }) => TRASH_TYPES.has(value?.type));
}

export const replaceClientsAndQuotes = async (archive: CompleteArchive, userId: string, isCurrent: () => boolean, expectedToken: number) => {
  const replaced = await replaceRecords(archive, userId, isCurrent, expectedToken);
  if (replaced) await sweepBlobs(userId).catch(() => {});
  return replaced;
};

// ---------------------------------------------------------------------------
// Another workspace's database (#55): only for the cleanup after access is lost
// (workspaceCleanup.ts). Invited scopes only (`userId~workspaceId`): the
// personal database, which is today's, can never be targeted.
// ---------------------------------------------------------------------------
function lostScopeName(scope: string) {
  if (!scope.includes('~')) throw new Error('OFFLINE_SCOPE_PROTECTED');
  return `${DB_NAME_PREFIX}${scope}`;
}

export interface ScopeWork { pending: number; quotes: { id: string; roomIds: string[] }[] }

/** Unsent work and stored quotes of a workspace database, without switching to it or creating it. */
export async function countScopeWork(scope: string): Promise<ScopeWork> {
  const name = lostScopeName(scope);
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(name);
    let absent = false;
    request.onupgradeneeded = () => { absent = true; request.transaction!.abort(); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = event => { if (absent) { event.preventDefault(); resolve(null); } else reject(request.error); };
  });
  if (!db) return { pending: 0, quotes: [] };
  try {
    const stores = ['queue', 'uploads', 'quotes'].filter(store => db.objectStoreNames.contains(store));
    if (!stores.length) return { pending: 0, quotes: [] };
    return await new Promise<ScopeWork>((resolve, reject) => {
      const tx = db.transaction(stores, 'readonly');
      const queue = stores.includes('queue') ? tx.objectStore('queue').count() : null;
      const uploads = stores.includes('uploads') ? tx.objectStore('uploads').getAll() : null;
      const quotes = stores.includes('quotes') ? tx.objectStore('quotes').getAll() : null;
      tx.oncomplete = () => resolve({
        pending: (queue?.result ?? 0) + (uploads?.result ?? []).filter((row: any) => row?.status !== 'done').length,
        quotes: (quotes?.result ?? []).map((row: any) => ({ id: row.id, roomIds: (row.quote_data?.rooms ?? []).map((room: any) => room?.id).filter(Boolean) })),
      });
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

/** Delete a workspace database, releasing this tab's connection first. */
export async function deleteScopeDatabase(scope: string): Promise<void> {
  await dropDatabase(scope, lostScopeName(scope));
}

/** «Chiudi account» (#63): the account's own database, after the server deleted its data. */
export async function deleteOwnDatabase(userId: string): Promise<void> {
  const scope = userScope(userId);
  await dropDatabase(scope, `${DB_NAME_PREFIX}${scope}`);
}

async function dropDatabase(scope: string, name: string): Promise<void> {
  if (scope === activeUserScope) await changeUserScope(undefined, true);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    // Other tabs close on `versionchange`; success then follows.
    const timer = setTimeout(() => reject(new Error('OFFLINE_DB_BLOCKED')), 10_000);
    request.onsuccess = () => { clearTimeout(timer); resolve(); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
  changedScopes.delete(scope);
}

// ---------------------------------------------------------------------------
// Platform hooks for src/services/localStore.ts (0.0.4). Not for UI code.
// ---------------------------------------------------------------------------
export class UnknownOperationError extends Error {
  readonly code = 'OUTBOX_OPERATION_UNKNOWN';
  constructor(readonly type: string) { super(`Operazione non registrata: ${type}`); this.name = 'UnknownOperationError'; }
}

export interface OfflineTxContext {
  /** Queue an operation in this transaction. It must be registered and its payload must yield keys. */
  enqueue(type: string, payload: unknown, extraKeys?: string[]): void;
  /** Abort the transaction and reject with this error. */
  fail(error: Error): void;
  /** Dependency keys of every committed queue entry, as written (null = unreadable: may touch anything). */
  readQueueKeys(done: (keys: (string[] | null)[]) => void): void;
  /** Delete blobs no record references any more (requires the sweep stores, added automatically for readwrite). */
  sweep(candidates?: Set<string>): void;
}

/**
 * Run one IndexedDB transaction on the scoped database. A readwrite body may
 * stage local rows and queue entries atomically: either both commit or none.
 * Queue writes advance the snapshot token and notify other tabs.
 */
export async function withOfflineTransaction<T>(
  userId: string,
  stores: OfflineStore[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction, context: OfflineTxContext) => T,
  options: { records?: boolean } = {},
): Promise<T> {
  const db = await openDb(userId);
  const scope = mode === 'readwrite' ? withSweep([...stores, 'queue', 'settings']) : [...new Set([...stores, 'queue' as const])];
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(scope, mode);
    let failure: Error | null = null;
    let enqueued = false;
    let result: T;
    tx.oncomplete = () => {
      if (enqueued || options.records) notifyQueue(true, options.records === true);
      resolve(result);
    };
    tx.onabort = () => reject(failure ?? saveError(tx.error ?? new Error('OFFLINE_TX_ABORTED')));
    const context: OfflineTxContext = {
      enqueue(type, payload, extraKeys = []) {
        const entry = queueEntry(type, payload, extraKeys);
        if (!interpretable(entry)) throw new UnknownOperationError(type);
        if (!enqueued) advanceToken(tx);
        enqueued = true;
        tx.objectStore('queue').add(entry);
      },
      fail(error) { failure = error; try { tx.abort(); } catch { /* finished */ } },
      readQueueKeys(done) {
        const read = tx.objectStore('queue').getAll();
        read.onsuccess = () => done((read.result as QueueEntry[]).map(entry => entryKeys(entry)));
      },
      sweep(candidates) { sweepInTx(tx, candidates); },
    };
    try { result = body(tx, context); }
    catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
      try { tx.abort(); } catch { /* finished */ }
    }
  });
}

/** Content hash used for the `blobs` store (same as photos). */
export const blobHash = (dataUrl: string) => hashDataUrl(dataUrl);

function notifyQueue(broadcast = true, records = false) {
  window.dispatchEvent(new Event('myllo:queue'));
  if (broadcast) {
    // Older builds treat any message as a plain queue invalidation.
    try { queueChannel?.postMessage(records ? { kind: 'records' } : null); } catch { /* optional invalidation only */ }
  }
}

export async function pendingCount(userId?: string | null) {
  const db = await openDb(userId);
  return new Promise<number>((resolve,reject) => {
    const req = db.transaction('queue').objectStore('queue').count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Queue helpers
// Low-level append. Known operations are stamped with this build's format and
// keys; an already versioned entry (e.g. restored or written by another build)
// is stored exactly as given so that it is never reinterpreted.
export const enqueueOperation = async (op: { type: string; payload: any; ts?: number; v?: number; keys?: string[] }, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['queue', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('queue');
    const stamped = op.v === undefined && derivedKeys(op.type, op.payload) ? queueEntry(op.type, op.payload) : op;
    store.add({ ...stamped, ts: op.ts || Date.now() });
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Return array of queue entries including their keys (safe to use outside a long-lived transaction)
export const peekQueue = async (userId?: string | null, hydrate = true): Promise<{ key: IDBValidKey; value: any }[]> => {
  const idb = await openDb(userId);
  return new Promise<any[]>((resolve, reject) => {
    const tx = idb.transaction(['queue', 'blobs'], 'readonly');
    const store = tx.objectStore('queue');
    const entries: { key: IDBValidKey; value: any }[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        // Replay needs the real bytes: resolve references inside this transaction.
        if (hydrate) hydrateInTx(tx, entries.map(entry => entry.value?.payload?.quote), () => {});
        return;
      }
      entries.push({ key: cursor.primaryKey, value: cursor.value });
      cursor.continue();
    };
    tx.oncomplete = () => resolve(entries);
    tx.onabort = () => reject(tx.error);
    req.onerror = () => reject(req.error);
  });
};

// `context.expectedRevision`: server revision observed by the revision check
// just before the write (migrated schema, #30); the write is conditioned on it.
type CoreHandler = (payload: any, userId: string, entry: QueueEntry, context: OutboxRunContext) => Promise<{ quoteNumber?: string | number } | void>;
// The built-in replayable operations. They are registered in the outbox
// registry like any extension, but keep their dedicated acknowledgement,
// revision check and rebasing below. A type unknown to the registry, or an
// entry written by a newer format, is quarantined and never deleted.
const coreHandlers: Record<string, CoreHandler> = {
  createClient: async (payload, userId, entry) => { await remoteDb.createClient(payload.client, userId, entry.overwrite ? { overwrite: true } : undefined); },
  updateClient: async (payload, userId, _entry, context) => { await remoteDb.updateClient(payload.client, userId, context); },
  deleteClient: async (payload, userId, _entry, context) => { await remoteDb.deleteClient(payload.clientId, userId, context); },
  createQuote: async (payload, userId, entry) => ({ quoteNumber: (await remoteDb.createQuote(payload.clientId, payload.quote, userId, entry.overwrite ? { overwrite: true } : undefined))?.quote_number }),
  updateQuote: async (payload, userId, _entry, context) => { await remoteDb.updateQuote(payload.quote, userId, context); },
  deleteQuote: async (payload, userId, _entry, context) => { await remoteDb.deleteQuote(payload.quoteId, userId, context); },
  upsertCompanySettings: async (payload, userId, _entry, context) => { await remoteDb.upsertCompanySettings(userId, payload.settings, context); },
  // #50: trash. Unknown to older builds, which quarantine them (and keep them).
  restoreClient: async (payload, userId) => { await remoteDb.restoreClient(payload.clientId, userId); },
  restoreQuote: async (payload, userId) => { await remoteDb.restoreQuote(payload.quoteId, userId); },
  purgeClient: async (payload, userId, entry) => { await remoteDb.purgeClient(payload.clientId, userId, entry.overwrite ? { force: true } : {}); },
  purgeQuote: async (payload, userId, entry) => { await remoteDb.purgeQuote(payload.quoteId, userId, entry.overwrite ? { force: true } : {}); },
};
for (const [type, handler] of Object.entries(coreHandlers)) {
  registerOperation({
    type,
    keys: payload => derivedKeys(type, payload),
    run: (payload, context) => handler(payload, context.userId, context.entry as QueueEntry, context),
  });
}

/**
 * Acknowledge an extension operation: optional local bookkeeping declared by
 * the operation and removal of exactly this entry, in one transaction. If the
 * bookkeeping throws, nothing is committed and the entry stays queued.
 */
async function acknowledgeExtension(key: IDBValidKey, operation: OutboxOperation, payload: unknown, result: unknown, userId: string) {
  const db = await openDb(userId);
  await new Promise<void>((resolve, reject) => {
    const stores = [...new Set(['queue', 'settings', ...(operation.ackStores ?? [])])];
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => { notifyQueue(true, Boolean(operation.ackStores?.length)); resolve(); };
    tx.onabort = () => reject(saveError(tx.error ?? new Error('OUTBOX_ACK_ABORTED')));
    try {
      advanceToken(tx);
      tx.objectStore('queue').delete(key);
      operation.onAcknowledged?.(tx, payload, result);
    } catch (error) {
      try { tx.abort(); } catch { /* already finished */ }
      reject(saveError(error));
    }
  });
}

/**
 * Split the committed queue, in order, into entries this build may send now
 * and entries held back: uninterpretable entries (quarantined), entries the
 * server rejected (blocked), entries waiting for their retry backoff (or that
 * already failed in this run), and any later entry depending on one of them
 * through a shared key. Nothing is removed from storage here.
 */
type PlanOptions = { now?: number; ignoreBackoff?: boolean; failed?: Set<IDBValidKey> };
function planReplay<T extends { key?: IDBValidKey; value: any }>(entries: T[], options: PlanOptions = {}) {
  const now = options.now ?? Date.now();
  const blockedKeys = new Set<string>();
  let blockAll = false;
  const sendable: T[] = [];
  const rejected: T[] = [];
  let quarantined = 0;
  let held = 0;
  let waiting = 0;
  let serverWaiting = 0;
  let serverRetryAt: number | undefined;
  let retryAt: number | undefined;
  for (const entry of entries) {
    const keys = entryKeys(entry.value);
    if (!interpretable(entry.value)) {
      quarantined++;
      if (keys) keys.forEach(key => blockedKeys.add(key)); else blockAll = true;
      continue;
    }
    const value = entry.value as QueueEntry;
    const serverDeadline = validRetryDeadline(value.retryAfterAt) ? value.retryAfterAt : 0;
    const localDeadline = validRetryDeadline(value.nextAttemptAt) ? value.nextAttemptAt : 0;
    if (blockAll || keys!.some(key => blockedKeys.has(key))) held++;
    else if (value.blocked) rejected.push(entry);
    else if ((entry.key !== undefined && options.failed?.has(entry.key)) ||
      serverDeadline > now ||
      (!options.ignoreBackoff && localDeadline > now)) {
      waiting++;
      if (serverDeadline > now) {
        serverWaiting++;
        serverRetryAt = Math.min(serverRetryAt ?? Infinity, serverDeadline);
      }
      const due = Math.max(localDeadline, serverDeadline);
      if (due > now) retryAt = Math.min(retryAt ?? Infinity, due);
    } else {
      sendable.push(entry);
      continue;
    }
    keys!.forEach(key => blockedKeys.add(key));
  }
  return { sendable, rejected, quarantined, held, waiting, retryAt, serverWaiting, serverRetryAt };
}

export interface BlockedOperation { key: IDBValidKey; type: string; reason: BlockReason; at: number; label?: string; revisionConflict?: true; contentConflict?: true }
export async function queueStatus(userId?: string | null) {
  const entries = await peekQueue(userId, false);
  const { quarantined, held, waiting, rejected, serverWaiting, serverRetryAt } = planReplay(entries);
  const manualSendable = planReplay(entries, { ignoreBackoff: true }).sendable.length;
  const blockedOperations: BlockedOperation[] = rejected.map(({ key, value }) => {
    const label = CORE_OPERATION_TYPES.has(value.type) ? value.payload?.client?.name ?? value.payload?.quote?.subject : safeLabel(value.type, value.payload);
    return { key: key!, type: value.type, reason: value.blocked.reason, at: value.blocked.at, ...(typeof label === 'string' && label ? { label } : {}),
      ...(value.blocked.code === REVISION_CONFLICT ? { revisionConflict: true as const } : {}),
      ...(value.blocked.code === CREATE_CONTENT_CONFLICT ? { contentConflict: true as const } : {}) };
  });
  return { count: entries.length, quarantined, held, blocked: rejected.length, waiting, blockedOperations, hasUnsupportedOperation: quarantined > 0, manualSendable, serverWaiting, serverRetryAt };
}

/** Window event carrying `{ message, type }` when the replay dropped an operation refused for permission (#55). */
export const SYNC_DROPPED_EVENT = 'myllo:sync-dropped';
export interface SyncDroppedNotice { message: string; type: string }

const entryLabel = (entry: QueueEntry): string | undefined => {
  const label = CORE_OPERATION_TYPES.has(entry.type) ? entry.payload?.client?.name ?? entry.payload?.quote?.subject : safeLabel(entry.type, entry.payload);
  return typeof label === 'string' && label ? label : undefined;
};

/**
 * #55: remove an operation the server refused for permission, with the later
 * operations of the same record (they would be refused too), only if the very
 * same entry is still queued. The local copy is replaced by the next refresh
 * once the queue is empty. Announces it with an Italian notice.
 */
async function dropRefusedEntry(key: IDBValidKey, original: QueueEntry, userId: string): Promise<boolean> {
  const db = await openDb(userId);
  const dropped = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(['queue', 'settings'], 'readwrite');
    let changed = false;
    tx.oncomplete = () => { if (changed) notifyQueue(); resolve(changed); };
    tx.onabort = () => reject(saveError(tx.error));
    const store = tx.objectStore('queue');
    const read = store.get(key);
    read.onsuccess = () => {
      const current = read.result as QueueEntry | undefined;
      if (!interpretable(current) || current.ts !== original.ts || current.type !== original.type) return;
      advanceToken(tx);
      changed = true;
      store.delete(key);
      const record = conflictRecordOf(current.type, current.payload);
      if (!record) return;
      const later = store.openCursor(IDBKeyRange.lowerBound(key, true));
      later.onsuccess = () => {
        const cursor = later.result;
        if (!cursor) return;
        const entry = cursor.value as QueueEntry;
        if (interpretable(entry) && sameRecord(conflictRecordOf(entry.type, entry.payload), record)) cursor.delete();
        cursor.continue();
      };
    };
  });
  if (dropped && typeof window !== 'undefined') {
    const detail: SyncDroppedNotice = { message: permissionNotice(entryLabel(original)), type: original.type };
    window.dispatchEvent(new CustomEvent(SYNC_DROPPED_EVENT, { detail }));
  }
  return dropped;
}

/** Persist the outcome of a failed attempt, only if the very same entry is still queued. */
async function recordFailure(key: IDBValidKey, original: QueueEntry, failure: Exclude<RemoteFailure, { kind: 'auth' }>, userId: string) {
  const db = await openDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('queue', 'readwrite');
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(saveError(tx.error));
    const store = tx.objectStore('queue');
    const read = store.get(key);
    read.onsuccess = () => {
      const current = read.result as QueueEntry | undefined;
      const now = Date.now();
      // Coalesced or acknowledged meanwhile (another tab): never resurrect it.
      // A server-directed deadline nevertheless applies to a newer staged edit
      // of the same quote, including an edit made while this upload was active.
      if (!interpretable(current)) {
        if (failure.kind === 'transient' && failure.retryAfterAt && failure.retryAfterAt > now && original.type === 'updateQuote') {
          const deadline = failure.retryAfterAt;
          const request = store.openCursor(IDBKeyRange.lowerBound(key, true));
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            const newer = cursor.value as QueueEntry;
            if (interpretable(newer) && newer.type === 'updateQuote' && newer.payload.quote.id === original.payload.quote.id) {
              cursor.update({ ...newer, retryAfterAt: Math.max(validRetryDeadline(newer.retryAfterAt) ? newer.retryAfterAt : 0, deadline), nextAttemptAt: Math.max(validRetryDeadline(newer.nextAttemptAt) ? newer.nextAttemptAt : 0, deadline) });
              return;
            }
            cursor.continue();
          };
        }
        return;
      }
      const attempts = (Number.isSafeInteger(current.attempts) ? current.attempts! : 0) + 1;
      const { nextAttemptAt: _next, retryAfterAt: _retryAfter, blocked: _blocked, lastError: _last, ...rest } = current;
      const code = failure.code ? { lastError: failure.code } : {};
      store.put(failure.kind === 'permanent'
        ? { ...rest, attempts, ...code, blocked: { reason: failure.reason, at: now, ...(failure.code ? { code: failure.code } : {}) } }
        : { ...rest, attempts, ...code,
          nextAttemptAt: Math.max(now + backoffDelay(attempts), failure.retryAfterAt ?? 0),
          ...(failure.retryAfterAt !== undefined ? { retryAfterAt: failure.retryAfterAt } : {}) }, key);
    };
  });
}

/**
 * Selective retry (#29): clear the blocked/backoff state of one queued
 * operation so the next replay sends it again. Returns false if the entry no
 * longer exists or cannot be interpreted by this build. Order per key is kept:
 * the entry stays in its original position in the queue. A server-directed
 * wait cannot be bypassed by selecting a retry.
 */
export async function retryQueueEntry(key: IDBValidKey, userId: string): Promise<boolean> {
  const db = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction('queue', 'readwrite');
    let changed = false;
    tx.oncomplete = () => { if (changed) notifyQueue(); resolve(changed); };
    tx.onabort = () => reject(saveError(tx.error));
    const store = tx.objectStore('queue');
    const read = store.get(key);
    read.onsuccess = () => {
      const current = read.result as QueueEntry | undefined;
      if (!interpretable(current) || (validRetryDeadline(current.retryAfterAt) && current.retryAfterAt > Date.now())) return;
      const { nextAttemptAt: _next, retryAfterAt: _retryAfter, blocked: _blocked, attempts: _attempts, ...rest } = current;
      // Retrying an edit blocked by a revision conflict is the user's explicit
      // choice to overwrite the server copy (#30): drop the base check.
      if (current.blocked?.code === REVISION_CONFLICT) delete rest.base;
      // Purging an item restored elsewhere meanwhile: the explicit choice to delete it anyway (#50).
      if (current.blocked?.code === REVISION_CONFLICT && /^purge(Client|Quote)$/.test(current.type)) rest.overwrite = true;
      // Retrying a create whose earlier commit holds other content is the
      // explicit choice to overwrite that record (#29); identity and owner
      // are still verified and no second record or number is created.
      if (current.blocked?.code === CREATE_CONTENT_CONFLICT && /^create(Quote|Client)$/.test(current.type)) rest.overwrite = true;
      store.put(rest, key);
      changed = true;
    };
  });
}

/**
 * The user's explicit choice to keep the server copy of a record whose queued
 * operation conflicted (#29, #30): remove that operation and every later
 * queued operation of the same record (quote, customer or company settings).
 * The local copy is replaced by the next archive/settings refresh, which runs
 * once the queue is empty. Only an entry blocked by a revision conflict or by
 * a create content conflict can be discarded; returns false otherwise.
 */
export async function discardConflictingEdit(key: IDBValidKey, userId: string): Promise<boolean> {
  const db = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(['queue', 'settings'], 'readwrite');
    let changed = false;
    tx.oncomplete = () => { if (changed) notifyQueue(); resolve(changed); };
    tx.onabort = () => reject(saveError(tx.error));
    const store = tx.objectStore('queue');
    const read = store.get(key);
    read.onsuccess = () => {
      const current = read.result as QueueEntry | undefined;
      const code = current?.blocked?.code;
      if (!interpretable(current) || (code !== REVISION_CONFLICT && code !== CREATE_CONTENT_CONFLICT)) return;
      const record = conflictRecordOf(current.type, current.payload);
      if (!record) return;
      advanceToken(tx);
      changed = true;
      const cursor = store.openCursor(IDBKeyRange.lowerBound(key));
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item) return;
        const entry = item.value as QueueEntry;
        if (interpretable(entry) && sameRecord(conflictRecordOf(entry.type, entry.payload), record)) item.delete();
        item.continue();
      };
    };
  });
}

export const clearQueueItem = async (key: IDBValidKey, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['queue', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('queue');
    store.delete(key);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

/**
 * After the server accepted an upload its copy is exactly that payload: record
 * its revision on the local row and rebase later queued operations of the same
 * record (staged while the upload was in flight) onto it (#30). Entries
 * without a base (legacy, or an explicit overwrite) are left as they are.
 */
const STORE_OF: Record<RecordKind, 'quotes' | 'clients' | 'settings'> = { quote: 'quotes', client: 'clients', settings: 'settings' };
function markRecordSyncedInTx(tx: IDBTransaction, key: IDBValidKey, record: RecordRef, revision: string | null, number?: string) {
  const store = tx.objectStore(STORE_OF[record.kind]);
  const request = store.get(record.id);
  request.onsuccess = () => {
    if (!request.result) return;
    store.put({
      ...request.result,
      ...(number ? { quote_data: { ...request.result.quote_data, quoteNumber: number } } : {}),
      ...(revision ? { synced: revision } : {}),
    });
  };
  if (!revision) return;
  const later = tx.objectStore('queue').openCursor(IDBKeyRange.lowerBound(key, true));
  later.onsuccess = () => {
    const cursor = later.result;
    if (!cursor) return;
    const entry = cursor.value as QueueEntry;
    if (interpretable(entry) && sameRecord(recordOf(entry.type, entry.payload), record) &&
      typeof entry.base === 'string' && entry.base && entry.base !== revision) cursor.update({ ...entry, base: revision });
    cursor.continue();
  };
}
function markSyncedInTx(tx: IDBTransaction, key: IDBValidKey, quoteId: string, revision: string | null, number?: string) {
  markRecordSyncedInTx(tx, key, { kind: 'quote', id: quoteId, value: null }, revision, number);
}

/** Acknowledge a customer or settings upload: the server copy is now this payload (#30). */
async function acknowledgeRecord(key: IDBValidKey, record: RecordRef, userId: string) {
  const db = await openDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(saveError(tx.error));
    markRecordSyncedInTx(tx, key, record, record.value === null ? null : revisionFor[record.kind](record.value));
    tx.objectStore('queue').delete(key);
  });
}

async function acknowledgeCreatedQuote(key: IDBValidKey, quote: Quote, quoteNumber: string | number | undefined, userId: string) {
  const quoteId = quote.id;
  const db = await openDb(userId);
  const number = quoteNumber == null ? undefined : String(quoteNumber);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(saveError(tx.error));
    markSyncedInTx(tx, key, quoteId, quoteRevision(quote), number);
    tx.objectStore('queue').delete(key);
  });
  if (number && activeUserScope === encodeURIComponent(userId)) {
    window.dispatchEvent(new CustomEvent('myllo:quote-number', { detail: { userId, quoteId, quoteNumber: number } }));
  }
}

async function acknowledgeUpdatedQuote(key: IDBValidKey, quote: Quote, userId: string) {
  const db = await openDb(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(saveError(tx.error));
    markSyncedInTx(tx, key, quote.id, quoteRevision(quote));
    tx.objectStore('queue').delete(key);
  });
}

/**
 * Server-assigned numbers already stored on this device for the given quotes.
 * Another tab may have acknowledged the creation (it only broadcasts a queue
 * invalidation), so screens reconcile their in-memory copy from here (#74).
 */
export async function getQuoteNumbers(userId: string, quoteIds: string[]): Promise<Map<string, string>> {
  const numbers = new Map<string, string>();
  if (!quoteIds.length) return numbers;
  const db = await openDb(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('quotes', 'readonly');
    const store = tx.objectStore('quotes');
    for (const id of new Set(quoteIds)) {
      const request = store.get(id);
      request.onsuccess = () => {
        const number = request.result?.quote_data?.quoteNumber;
        if (number != null && number !== '') numbers.set(id, String(number));
      };
    }
    tx.oncomplete = () => resolve(numbers);
    tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_QUOTE_NUMBERS_UNREADABLE'));
  });
}

// Local snapshot and its pending upload must commit together.
// `expected` (#30) is the revision of the copy the editor started from: if the
// stored copy changed since (another tab, or an archive refresh it ran), the
// write is refused with QuoteConflictError instead of silently overwriting.
export async function stageQuote(clientId: string, quote: Quote, userId?: string | null, expected?: string | null) {
  // #58a: a list-only shell must never replace a document (local copy or server).
  if ((quote as unknown as Record<string, unknown>)?.[QUOTE_SHELL] === true) throw new Error('QUOTE_SHELL_WRITE');
  const { stored, blobs } = await externalizeQuote(quote);
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(withSweep(['quotes', 'queue', 'settings', 'blobs']), 'readwrite');
    let conflict: QuoteConflictError | null = null;
    let synced: string | undefined;
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(true, true); resolve(); };
    tx.onabort = () => reject(conflict ?? saveError(tx.error));
    try {
      const quotes = tx.objectStore('quotes');
      putBlobs(tx, blobs);
      const current = quotes.get(quote.id);
      let released = new Set<string>();
      // Requests of one transaction complete in order: the upload below
      // carries the same (server-numbered) copy as the local snapshot.
      let staged = stored;
      current.onsuccess = () => {
        if (typeof expected === 'string' && expected) {
          const verdict = checkRevision(expected, current.result?.quote_data, stored, Boolean(current.result));
          if (verdict !== 'ok') {
            conflict = new QuoteConflictError(quote.id, current.result ? quoteRevision(current.result.quote_data) : null, verdict === 'missing');
            tx.abort();
            return;
          }
        }
        synced = syncedOf(current.result).synced;
        const number = current.result?.quote_data?.quoteNumber;
        // The stored number comes only from a server acknowledgement or the
        // archive: it wins over any copy the editor may hold (#74).
        const next = number ? { ...stored, quoteNumber: number } : stored;
        staged = next;
        quotes.put({ id: quote.id, client_id: clientId, quote_data: next, ...(synced ? { synced } : {}) });
        released = referencedHashes(current.result?.quote_data);
      };
      const queue = tx.objectStore('queue');
      const last = queue.openCursor(null, 'prev');
      last.onsuccess = () => {
        if (conflict) return;
        const previous = last.result;
        // Acknowledge by unique key so an older upload cannot clear this version.
        // Never coalesce into an entry this build cannot interpret (e.g. a
        // newer format with the same type name).
        const nextEntry = queueEntry('updateQuote', {quote: staged}, [`client:${clientId}`]);
        // The server revision this edit builds on (#30): the last synchronised copy.
        if (synced) nextEntry.base = synced;
        if (interpretable(previous?.value) && previous!.value.type === 'updateQuote' && previous!.value.payload.quote.id === quote.id) {
          // A coalesced chain keeps the base of its first edit (or its absence,
          // after the user explicitly chose to overwrite the server copy).
          if (typeof previous!.value.base === 'string' && previous!.value.base) nextEntry.base = previous!.value.base;
          else delete nextEntry.base;
          const deadline = previous!.value.retryAfterAt;
          if (validRetryDeadline(deadline) && deadline > Date.now()) {
            nextEntry.retryAfterAt = deadline;
            nextEntry.nextAttemptAt = deadline;
          }
          previous!.delete();
        }
        queue.add(nextEntry);
        // Blobs of photos this edit removed: delete only if nothing else references them.
        sweepInTx(tx, released);
      };
    } catch (error) {
      tx.abort();
      reject(saveError(error));
    }
  });
}

export type ReplayOutcome = 'confirmed' | 'pending' | 'offline' | 'error' | 'unauthorized' | 'unsupported' | 'busy';
type ReplayReason = 'queue-read' | 'session' | 'remote' | 'blocked' | 'lock-unavailable' | 'unauthorized' | 'unsupported' | 'pending' | 'offline' | 'busy';
export interface ReplayStatus {
  state: 'idle' | 'syncing' | 'error';
  lastConfirmedAt: number | null;
  reason?: ReplayReason;
}

let replayStatus: ReplayStatus = { state: 'idle', lastConfirmedAt: null };
export function getReplayStatus(userId?: string | null): ReplayStatus {
  if (!userId || userScope(userId) !== activeUserScope) return { state: 'idle', lastConfirmedAt: null };
  return { ...replayStatus };
}

let syncTimer: ReturnType<typeof setTimeout>;
let inFlight: { generation: number; promise: Promise<ReplayOutcome> } | undefined;
const MAX_PASSES = 4;
const LOCK_WAIT_MS = 5000;
const SYNC_DEBOUNCE_MS = 400;
function currentScope(userId: string, generation: number) {
  return generation === scopeGeneration && userScope(userId) === activeUserScope;
}

function setReplayStatus(generation: number, state: ReplayStatus['state'], reason?: ReplayReason, confirmed = false) {
  if (generation !== scopeGeneration) return;
  const lastConfirmedAt = confirmed ? Date.now() : replayStatus.lastConfirmedAt;
  if (state === replayStatus.state && reason === replayStatus.reason && lastConfirmedAt === replayStatus.lastConfirmedAt) return;
  replayStatus = { state, lastConfirmedAt, ...(reason ? { reason } : {}) };
  notifyQueue(false);
}

export interface ReplayOptions {
  /** An explicit user request bypasses local jitter, but never a server-directed Retry-After. */
  manual?: boolean;
}

// Coalesce repeated resume, online and manual retry requests in the same scope.
// A generation, not just the ID, prevents an old A→B→A request from clearing
// durable work or reporting success in the new session.
export function processQueue(userId?: string, options: ReplayOptions = {}): Promise<ReplayOutcome> {
  const generation = scopeGeneration;
  if (!userId || !currentScope(userId, generation)) return Promise.resolve('unauthorized');
  if (inFlight?.generation === generation) {
    // A manual retry must not be absorbed by an automatic run that respects backoff:
    // wait for it, then run again ignoring the waiting time.
    if (!options.manual) return inFlight.promise;
    return inFlight.promise.then(() => processQueue(userId, options));
  }
  const promise = Promise.resolve().then(() => replayWithLock(userId, generation, options.manual === true)).then(({ outcome, retryAt }) => {
    if (currentScope(userId, generation)) {
      if (outcome === 'pending' || outcome === 'busy') scheduleSync(userId);
      // Wake up when the earliest transient failure becomes due again.
      else if (retryAt !== undefined && navigator.onLine) scheduleSync(userId, Math.max(retryAt - Date.now(), SYNC_DEBOUNCE_MS));
    }
    return outcome;
  }).finally(() => {
    if (inFlight?.generation === generation) inFlight = undefined;
  });
  inFlight = { generation, promise };
  return promise;
}

export function scheduleSync(userId: string, delay = SYNC_DEBOUNCE_MS) {
  const generation = scopeGeneration;
  if (!currentScope(userId, generation)) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (currentScope(userId, generation)) void processQueue(userId);
  }, Math.min(delay, 2 ** 31 - 1));
  // A long backoff wait must not keep a non-browser runtime alive.
  (syncTimer as { unref?: () => void }).unref?.();
}

type ReplayResult = { outcome: ReplayOutcome; reason?: ReplayReason; retryAt?: number };
function interruption(userId: string, generation: number): ReplayResult | undefined {
  if (!currentScope(userId, generation)) return { outcome: 'unauthorized', reason: 'unauthorized' };
  if (!navigator.onLine) return { outcome: 'offline', reason: 'offline' };
}

async function replayWithLock(userId: string, generation: number, manual: boolean): Promise<{ outcome: ReplayOutcome; retryAt?: number }> {
  const finish = ({ outcome, reason, retryAt }: ReplayResult): { outcome: ReplayOutcome; retryAt?: number } => {
    if (!currentScope(userId, generation)) return { outcome: 'unauthorized' };
    if (outcome === 'confirmed' && !navigator.onLine) {
      setReplayStatus(generation, 'idle', 'offline');
      return { outcome: 'offline' };
    }
    if (outcome === 'confirmed') setReplayStatus(generation, 'idle', undefined, true);
    else setReplayStatus(generation, outcome === 'error' || outcome === 'unauthorized' || outcome === 'unsupported' ? 'error' : 'idle', reason);
    return { outcome, retryAt };
  };
  const initialInterruption = interruption(userId, generation);
  if (initialInterruption) return finish(initialInterruption);
  // Without a browser-provided origin-wide exclusive lock we cannot establish
  // that a second tab isn't replaying this same durable queue. Fail closed.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOCK_WAIT_MS);
  try {
    if (!navigator.locks?.request) return finish({ outcome: 'error', reason: 'lock-unavailable' });
    setReplayStatus(generation, 'syncing');
    const result = await navigator.locks.request(`myllo:replay:${userScope(userId)}`, {
      mode: 'exclusive', signal: controller.signal,
    }, async () => {
      clearTimeout(timer); // Only lock acquisition has this timeout.
      return replay(userId, generation, manual);
    });
    return finish(result);
  } catch {
    return finish(controller.signal.aborted
      ? { outcome: 'busy', reason: 'busy' }
      : { outcome: 'error', reason: 'lock-unavailable' });
  } finally { clearTimeout(timer); }
}

/** Outcome once nothing is sendable: quarantine first, then rejections, then backoff. */
function settle(plan: ReturnType<typeof planReplay>): ReplayResult {
  const retryAt = plan.retryAt === undefined ? {} : { retryAt: plan.retryAt };
  if (plan.quarantined) return { outcome: 'unsupported', reason: 'unsupported', ...retryAt };
  if (plan.rejected.length) return { outcome: 'error', reason: 'blocked', ...retryAt };
  if (plan.waiting) return { outcome: 'error', reason: 'remote', ...retryAt };
  return { outcome: 'pending', reason: 'pending' };
}

/**
 * Read the server copy of a record and compare it with the revision the queued
 * operation was based on (#30). Read-then-write narrows, but cannot close, the
 * race window until the server enforces a revision (docs/CONCURRENCY.md).
 */
async function checkRemoteRevision(record: RecordRef, base: string, userId: string, meta: { revision?: number }) {
  if (record.kind === 'quote') {
    const remote = await remoteDb.getQuoteForRevisionCheck(record.id, userId, meta);
    return record.value === null
      ? checkRevisionWith(quoteRevision, base, remote, null, remote !== null)
      : checkRevision(base, remote, record.value, remote !== null);
  }
  if (record.kind === 'client') {
    const remote = await remoteDb.getClientForRevisionCheck(record.id, userId, meta);
    return checkRevisionWith(clientRevision, base, remote, record.value, remote !== null);
  }
  const remote = await remoteDb.getCompanySettings(userId, meta);
  // No settings row: nothing on the server can be overwritten.
  return remote == null ? 'ok' : checkRevisionWith(settingsContentRevision, base, remote, record.value);
}

async function replay(userId: string, generation: number, manual = false): Promise<ReplayResult> {
  let stopped = interruption(userId, generation);
  if (stopped) return stopped;
  try {
    // Even an initially empty queue requires a server-confirmed identity.
    const authorized = await remoteDb.verifyReplaySession(userId);
    stopped = interruption(userId, generation);
    if (stopped) return stopped;
    if (!authorized) return { outcome: 'unauthorized', reason: 'unauthorized' };
  } catch {
    return interruption(userId, generation) ?? { outcome: 'error', reason: 'session' };
  }

  // Entries that failed during this run are not tried again before it ends,
  // even on a manual request that ignores the stored backoff.
  const failed = new Set<IDBValidKey>();
  // Re-read the committed queue after each pass: writes staged while a remote
  // request is active carry new keys and must not be hidden by a stale snapshot.
  // Bound passes to release the lock for other tabs even during heavy edits.
  for (let pass = 0; pass <= MAX_PASSES; pass++) {
    let entries: Awaited<ReturnType<typeof peekQueue>>;
    try { entries = await peekQueue(userId); }
    catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'queue-read' }; }
    stopped = interruption(userId, generation);
    if (stopped) return stopped;
    // #55: entries an older build blocked as refused for permission are dropped with a notice.
    const refused = entries.filter(({ value }) => interpretable(value) && value.blocked?.reason === 'forbidden');
    if (refused.length) {
      try { for (const { key, value } of refused) await dropRefusedEntry(key, value, userId); }
      catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'queue-read' }; }
      try { entries = await peekQueue(userId); }
      catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'queue-read' }; }
    }
    if (entries.length === 0) return { outcome: 'confirmed' };
    // Quarantined, rejected and backing-off entries (and their dependants)
    // stay durable and in order; independent work is still replayed.
    const plan = planReplay(entries, { ignoreBackoff: manual, failed });
    if (plan.sendable.length === 0) return settle(plan);
    if (pass === MAX_PASSES) return { outcome: 'pending', reason: 'pending' };

    // Keys of operations that failed in this pass: later work sharing one waits.
    const failedKeys = new Set<string>();
    // Revisions acknowledged in this pass. The snapshot above predates the
    // rebase each acknowledgement writes, so later entries of the same record
    // compare against the copy just uploaded, not their stale base (#30).
    const acknowledged = new Map<string, string>();
    for (const { key, value } of plan.sendable) {
      stopped = interruption(userId, generation);
      if (stopped) return stopped;
      const { type, payload } = value as QueueEntry;
      const keys = entryKeys(value)!;
      if (keys.some(k => failedKeys.has(k))) { keys.forEach(k => failedKeys.add(k)); continue; }
      let quoteNumber: string | number | undefined;
      let extensionResult: unknown;
      try {
        // #30: never overwrite or delete a server copy changed by another
        // device after this operation was based on it. Read-then-write
        // narrows, but cannot close, the race window until the server enforces
        // a revision (docs/CONCURRENCY.md); an explicit overwrite drops the base.
        const record = recordOf(type, payload);
        const stored = (value as QueueEntry).base;
        const base = record && typeof stored === 'string' && stored ? acknowledged.get(`${record.kind}:${record.id}`) ?? stored : stored;
        // On the migrated schema the check also yields the server revision it
        // saw, and the write below is conditioned on it: a concurrent write in
        // between makes it affect 0 rows and become an explicit conflict.
        const context: { expectedRevision?: number } = {};
        if (record && !type.startsWith('create') && typeof base === 'string' && base) {
          const meta: { revision?: number } = {};
          const verdict = await checkRemoteRevision(record, base, userId, meta);
          if (typeof meta.revision === 'number') context.expectedRevision = meta.revision;
          if (verdict === 'missing') throw { status: 404, code: 'PGRST116', message: 'Record no longer exists' };
          if (verdict === 'conflict') throw { status: 409, code: REVISION_CONFLICT, message: 'Record changed on the server' };
          stopped = interruption(userId, generation);
          if (stopped) return stopped;
        }
        const result = await withDeadline(getOperation(type)!.run(payload, { userId, entry: value as QueueEntry, ...context }));
        if (CORE_OPERATION_TYPES.has(type)) quoteNumber = (result as { quoteNumber?: string | number } | undefined)?.quoteNumber;
        else extensionResult = result;
      } catch (error) {
        stopped = interruption(userId, generation);
        if (stopped?.outcome === 'unauthorized') return stopped;
        const failure = classifyRemoteError(error);
        // A server-directed delay already received remains binding if the
        // connection drops just afterwards. Only the current account may write
        // it, and recordFailure never restores an acknowledged/old payload.
        if (stopped && !(failure.kind === 'transient' && failure.retryAfterAt !== undefined)) return stopped;
        // An expired session stops the whole replay; nothing is marked.
        if (failure.kind === 'auth') return { outcome: 'unauthorized', reason: 'unauthorized' };
        // #55: refused for permission: dropped with a notice, the rest of the queue goes on.
        if (isPermissionRefusal(error, failure)) {
          try { await dropRefusedEntry(key, value as QueueEntry, userId); }
          catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'remote' }; }
          if (stopped) return stopped;
          // Later work of the same record was dropped with it; anything else sharing a key waits for the next pass.
          keys.forEach(k => failedKeys.add(k));
          continue;
        }
        try { await recordFailure(key, value as QueueEntry, failure, userId); }
        catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'remote' }; }
        if (stopped) return stopped;
        failed.add(key);
        keys.forEach(k => failedKeys.add(k));
        continue;
      }
      try {
        // If the server has acknowledged the operation, finish its local
        // acknowledgement even if connectivity just dropped; use the original
        // unique key so a newer staged version remains queued.
        if (!currentScope(userId, generation)) return { outcome: 'unauthorized', reason: 'unauthorized' };
        if (type === 'createQuote') await acknowledgeCreatedQuote(key, payload.quote, quoteNumber, userId);
        else if (type === 'updateQuote') await acknowledgeUpdatedQuote(key, payload.quote, userId);
        else if (type === 'createClient' || type === 'updateClient' || type === 'upsertCompanySettings') await acknowledgeRecord(key, recordOf(type, payload)!, userId);
        else if (CORE_OPERATION_TYPES.has(type)) await clearQueueItem(key, userId);
        else await acknowledgeExtension(key, getOperation(type)!, payload, extensionResult, userId);
        const record = recordOf(type, payload);
        const revision = record && record.value !== null ? revisionFor[record.kind](record.value) : null;
        if (record && revision) acknowledged.set(`${record.kind}:${record.id}`, revision);
      } catch {
        // The local acknowledgement failed: stop, the entry is kept as it was.
        return interruption(userId, generation) ?? { outcome: 'error', reason: 'remote' };
      }
    }
  }
  return { outcome: 'pending', reason: 'pending' };
}
