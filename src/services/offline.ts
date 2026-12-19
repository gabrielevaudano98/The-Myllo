import type { Client, Quote } from '../../types';
// Lightweight IndexedDB helper + sync queue for offline-first support.
// Stores: clients, quotes, settings, queue
// Queue entries are objects: { id(auto), type: string, payload: any, ts: number }

import * as remoteDb from './db';

const DB_NAME_PREFIX = 'the_myllo_offline_';
const DB_VERSION = 1;
let activeUserScope = 'guest';
let scopeGeneration = 0;
let queueChannel: BroadcastChannel | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;
// An older tab must not resume writes once it has been asked to release its
// connection for a schema change. Reloading the app resets this in-memory gate.
const changedScopes = new Set<string>();

async function openDb(userId?: string | null): Promise<IDBDatabase> {
  const generation = scopeGeneration;
  const scope = userId ? encodeURIComponent(userId) : activeUserScope;
  if (scope !== activeUserScope) throw new Error('OFFLINE_SCOPE_CHANGED');
  if (changedScopes.has(scope)) throw new Error('OFFLINE_DB_VERSION_CHANGED');
  let opening = dbPromise;
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      let abandoned = false;
      const req = indexedDB.open(`${DB_NAME_PREFIX}${scope}`, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const idb = (ev.target as IDBOpenDBRequest).result;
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
      };
      req.onsuccess = () => {
        const db = req.result;
        if (abandoned) { db.close(); return; }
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
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      // An open request cannot be cancelled. Close any eventual connection.
      req.onblocked = () => {
        abandoned = true;
        reject(new Error('OFFLINE_DB_BLOCKED'));
      };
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

// Basic helpers
async function changeUserScope(userId?: string, renew = false) {
  const nextScope = userId ? encodeURIComponent(userId) : 'guest';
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
      channel.onmessage = () => { if (queueChannel === channel) notifyQueue(false); };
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
};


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
    const tx = idb.transaction(['clients', 'quotes'], 'readonly');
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

        const result = clients.map((c: any) => ({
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
        resolve(result);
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
export async function stageClient(client: import('../../types').ClientInfo, operation: 'createClient' | 'updateClient', userId: string) {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error);
    try {
      tx.objectStore('clients').put(client);
      tx.objectStore('queue').add({ type: operation, payload: { client }, ts: Date.now() });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export const deleteClient = async (clientId: string, userId?: string | null) => {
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
export async function stageDeleteClient(clientId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error ?? new Error('Eliminazione annullata'));
    try {
      tx.objectStore('clients').delete(clientId);
      const quotes = tx.objectStore('quotes');
      const request = quotes.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.value.client_id === clientId) cursor.delete();
        cursor.continue();
      };
      tx.objectStore('queue').add({ type: 'deleteClient', payload: { clientId }, ts: Date.now() });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export const saveQuote = async (clientId: string, quote: any, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['quotes', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('quotes');
    const payload = {
      id: quote.id,
      client_id: clientId,
      quote_data: quote
    };
    store.put(payload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

export async function stageNewQuote(clientId: string, quote: Quote, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error);
    try {
      tx.objectStore('quotes').put({ id: quote.id, client_id: clientId, quote_data: quote });
      tx.objectStore('queue').add({ type: 'createQuote', payload: { clientId, quote }, ts: Date.now() });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export const deleteQuote = async (quoteId: string, userId?: string | null) => {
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

export async function stageDeleteQuote(quoteId: string, userId: string) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error ?? new Error('Eliminazione annullata'));
    try {
      tx.objectStore('quotes').delete(quoteId);
      tx.objectStore('queue').add({ type: 'deleteQuote', payload: { quoteId }, ts: Date.now() });
    } catch (error) {
      tx.abort();
      reject(error);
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
      tx.objectStore('settings').put({ id: 'main', data: settings });
      tx.objectStore('queue').add({ type: 'upsertCompanySettings', payload: { settings }, ts: Date.now() });
    } catch (error) {
      tx.abort();
      reject(error);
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
      tx.objectStore('settings').put({ id: 'main', data: settings });
      commitSnapshotToken(tx, expectedToken);
      saved = true;
    });
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => reject(tx.error ?? new Error('Aggiornamento locale annullato'));
  });
}

// Replace entire clients + quotes stores with remote authoritative copy.
// This is used when the app fetches remote data and wants the local DB to mirror it.
// Replace both stores atomically. Keep local-only photo data for matching references.
export const replaceClientsAndQuotes = async (remoteClients: Client[], userId: string, isCurrent: () => boolean, expectedToken: number) => {
  const idb = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes', 'queue', 'settings'], 'readwrite');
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
          quotes.clear();
          for (const {info, quotes: documents} of remoteClients) {
            clients.put(info);
            for (const q of documents) {
              const previous = cache.get(q.id);
              for (const room of q.rooms ?? []) {
                if (!room.referencePhotos?.length) continue;
                const saved = previous?.rooms?.find(r => r.id === room.id)?.referencePhotos;
                for (const photo of room.referencePhotos) {
                  const url = saved?.find(p => p.id === photo.id)?.dataUrl;
                  if (!photo.dataUrl && url) photo.dataUrl = url;
                }
              }
              quotes.put({id: q.id, client_id: info.id, quote_data: q});
            }
          }
          commitSnapshotToken(tx, expectedToken);
          replaced = true;
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  });
};

function notifyQueue(broadcast = true) {
  window.dispatchEvent(new Event('myllo:queue'));
  if (broadcast) {
    try { queueChannel?.postMessage(null); } catch { /* optional invalidation only */ }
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
export const enqueueOperation = async (op: { type: string; payload: any; ts?: number }, userId?: string | null) => {
  const idb = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['queue', 'settings'], 'readwrite');
    advanceToken(tx);
    const store = tx.objectStore('queue');
    store.add({ ...op, ts: op.ts || Date.now() });
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Return array of queue entries including their keys (safe to use outside a long-lived transaction)
export const peekQueue = async (userId?: string | null): Promise<{ key: IDBValidKey; value: any }[]> => {
  const idb = await openDb(userId);
  return new Promise<any[]>((resolve, reject) => {
    const tx = idb.transaction('queue', 'readonly');
    const store = tx.objectStore('queue');
    const entries: { key: IDBValidKey; value: any }[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      entries.push({ key: cursor.primaryKey, value: cursor.value });
      cursor.continue();
    };
    tx.oncomplete = () => resolve(entries);
    tx.onabort = () => reject(tx.error);
    req.onerror = () => reject(req.error);
  });
};

const knownOperationTypes = new Set([
  'createClient', 'updateClient', 'deleteClient', 'createQuote',
  'updateQuote', 'deleteQuote', 'upsertCompanySettings',
]);

export async function queueStatus(userId?: string | null) {
  const entries = await peekQueue(userId);
  return { count: entries.length, hasUnsupportedOperation: entries.some(entry => !knownOperationTypes.has(entry.value?.type)) };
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

async function acknowledgeCreatedQuote(key: IDBValidKey, quoteId: string, quoteNumber: string | number | undefined, userId: string) {
  const db = await openDb(userId);
  const number = quoteNumber == null ? undefined : String(quoteNumber);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error);
    if (number) {
      const store = tx.objectStore('quotes');
      const request = store.get(quoteId);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, quote_data: { ...request.result.quote_data, quoteNumber: number } });
      };
    }
    tx.objectStore('queue').delete(key);
  });
  if (number && activeUserScope === encodeURIComponent(userId)) {
    window.dispatchEvent(new CustomEvent('myllo:quote-number', { detail: { userId, quoteId, quoteNumber: number } }));
  }
}

// Local snapshot and its pending upload must commit together.
export async function stageQuote(clientId: string, quote: Quote, userId?: string | null) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes','queue', 'settings'], 'readwrite');
    advanceToken(tx);
    tx.oncomplete = () => { notifyQueue(); resolve(); };
    tx.onabort = () => reject(tx.error);
    try {
      const quotes = tx.objectStore('quotes');
      const current = quotes.get(quote.id);
      current.onsuccess = () => {
        const number = current.result?.quote_data?.quoteNumber;
        const next = number && !quote.quoteNumber ? { ...quote, quoteNumber: number } : quote;
        quotes.put({ id: quote.id, client_id: clientId, quote_data: next });
      };
      const queue = tx.objectStore('queue');
      const last = queue.openCursor(null, 'prev');
      last.onsuccess = () => {
        const previous = last.result;
        // Acknowledge by unique key so an older upload cannot clear this version.
        if (previous?.value.type === 'updateQuote' && previous.value.payload.quote.id === quote.id) {
          previous.delete();
        }
        queue.add({type: 'updateQuote', payload: {quote}, ts: Date.now()});
      };
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export type ReplayOutcome = 'confirmed' | 'pending' | 'offline' | 'error' | 'unauthorized' | 'unsupported' | 'busy';
type ReplayReason = 'queue-read' | 'session' | 'remote' | 'lock-unavailable' | 'unauthorized' | 'unsupported' | 'pending' | 'offline' | 'busy';
export interface ReplayStatus {
  state: 'idle' | 'syncing' | 'error';
  lastConfirmedAt: number | null;
  reason?: ReplayReason;
}

let replayStatus: ReplayStatus = { state: 'idle', lastConfirmedAt: null };
export function getReplayStatus(userId?: string | null): ReplayStatus {
  if (!userId || encodeURIComponent(userId) !== activeUserScope) return { state: 'idle', lastConfirmedAt: null };
  return { ...replayStatus };
}

let syncTimer: ReturnType<typeof setTimeout>;
let inFlight: { generation: number; promise: Promise<ReplayOutcome> } | undefined;
const MAX_PASSES = 4;
const LOCK_WAIT_MS = 5000;
function currentScope(userId: string, generation: number) {
  return generation === scopeGeneration && encodeURIComponent(userId) === activeUserScope;
}

function setReplayStatus(generation: number, state: ReplayStatus['state'], reason?: ReplayReason, confirmed = false) {
  if (generation !== scopeGeneration) return;
  const lastConfirmedAt = confirmed ? Date.now() : replayStatus.lastConfirmedAt;
  if (state === replayStatus.state && reason === replayStatus.reason && lastConfirmedAt === replayStatus.lastConfirmedAt) return;
  replayStatus = { state, lastConfirmedAt, ...(reason ? { reason } : {}) };
  notifyQueue(false);
}

// Coalesce repeated resume, online and manual retry requests in the same scope.
// A generation, not just the ID, prevents an old A→B→A request from clearing
// durable work or reporting success in the new session.
export function processQueue(userId?: string): Promise<ReplayOutcome> {
  const generation = scopeGeneration;
  if (!userId || !currentScope(userId, generation)) return Promise.resolve('unauthorized');
  if (inFlight?.generation === generation) return inFlight.promise;
  const promise = Promise.resolve().then(() => replayWithLock(userId, generation)).then(outcome => {
    if (currentScope(userId, generation) && (outcome === 'pending' || outcome === 'busy')) scheduleSync(userId);
    return outcome;
  }).finally(() => {
    if (inFlight?.generation === generation) inFlight = undefined;
  });
  inFlight = { generation, promise };
  return promise;
}

export function scheduleSync(userId: string) {
  const generation = scopeGeneration;
  if (!currentScope(userId, generation)) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (currentScope(userId, generation)) void processQueue(userId);
  }, 400);
}

type ReplayResult = { outcome: ReplayOutcome; reason?: ReplayReason };
function interruption(userId: string, generation: number): ReplayResult | undefined {
  if (!currentScope(userId, generation)) return { outcome: 'unauthorized', reason: 'unauthorized' };
  if (!navigator.onLine) return { outcome: 'offline', reason: 'offline' };
}

async function replayWithLock(userId: string, generation: number): Promise<ReplayOutcome> {
  const finish = ({ outcome, reason }: ReplayResult): ReplayOutcome => {
    if (!currentScope(userId, generation)) return 'unauthorized';
    if (outcome === 'confirmed' && !navigator.onLine) {
      setReplayStatus(generation, 'idle', 'offline');
      return 'offline';
    }
    if (outcome === 'confirmed') setReplayStatus(generation, 'idle', undefined, true);
    else setReplayStatus(generation, outcome === 'error' || outcome === 'unauthorized' || outcome === 'unsupported' ? 'error' : 'idle', reason);
    return outcome;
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
    const result = await navigator.locks.request(`myllo:replay:${encodeURIComponent(userId)}`, {
      mode: 'exclusive', signal: controller.signal,
    }, async () => {
      clearTimeout(timer); // Only lock acquisition has this timeout.
      return replay(userId, generation);
    });
    return finish(result);
  } catch {
    return finish(controller.signal.aborted
      ? { outcome: 'busy', reason: 'busy' }
      : { outcome: 'error', reason: 'lock-unavailable' });
  } finally { clearTimeout(timer); }
}

async function replay(userId: string, generation: number): Promise<ReplayResult> {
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

  // Re-read the committed queue after each pass: writes staged while a remote
  // request is active carry new keys and must not be hidden by a stale snapshot.
  // Bound passes to release the lock for other tabs even during heavy edits.
  for (let pass = 0; pass <= MAX_PASSES; pass++) {
    let entries: Awaited<ReturnType<typeof peekQueue>>;
    try { entries = await peekQueue(userId); }
    catch { return interruption(userId, generation) ?? { outcome: 'error', reason: 'queue-read' }; }
    stopped = interruption(userId, generation);
    if (stopped) return stopped;
    if (entries.length === 0) return { outcome: 'confirmed' };
    if (pass === MAX_PASSES) return { outcome: 'pending', reason: 'pending' };

    for (const { key, value } of entries) {
      stopped = interruption(userId, generation);
      if (stopped) return stopped;
      if (!knownOperationTypes.has(value?.type)) return { outcome: 'unsupported', reason: 'unsupported' };
      const { type, payload } = value;
      try {
        let quoteNumber: string | number | undefined;
        if (type === 'createClient') await remoteDb.createClient(payload.client, userId);
        else if (type === 'updateClient') await remoteDb.updateClient(payload.client, userId);
        else if (type === 'deleteClient') await remoteDb.deleteClient(payload.clientId, userId);
        else if (type === 'createQuote') {
          const created = await remoteDb.createQuote(payload.clientId, payload.quote, userId);
          quoteNumber = created?.quote_number;
        } else if (type === 'updateQuote') await remoteDb.updateQuote(payload.quote, userId);
        else if (type === 'deleteQuote') await remoteDb.deleteQuote(payload.quoteId, userId);
        else if (type === 'upsertCompanySettings') await remoteDb.upsertCompanySettings(userId, payload.settings);
        // If the server has acknowledged the operation, finish its local
        // acknowledgement even if connectivity just dropped; use the original
        // unique key so a newer staged version remains queued.
        if (!currentScope(userId, generation)) return { outcome: 'unauthorized', reason: 'unauthorized' };
        if (type === 'createQuote') await acknowledgeCreatedQuote(key, payload.quote.id, quoteNumber, userId);
        else await clearQueueItem(key, userId);
      } catch {
        // Preserve the first failed operation and any dependent later work.
        return interruption(userId, generation) ?? { outcome: 'error', reason: 'remote' };
      }
    }
  }
  return { outcome: 'pending', reason: 'pending' };
}
