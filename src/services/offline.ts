import type { Client, Quote } from '../../types';
// Lightweight IndexedDB helper + sync queue for offline-first support.
// Stores: clients, quotes, settings, queue
// Queue entries are objects: { id(auto), type: string, payload: any, ts: number }

import * as remoteDb from './db'; // used only in some helper flows if needed (not required here)

const DB_NAME_PREFIX = 'the_myllo_offline_';
const DB_VERSION = 1;
let activeUserScope = 'guest';
let dbPromise: Promise<IDBDatabase> | null = null;
// An older tab must not resume writes once it has been asked to release its
// connection for a schema change. Reloading the app resets this in-memory gate.
const changedScopes = new Set<string>();

async function openDb(userId?: string | null): Promise<IDBDatabase> {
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
  if (scope !== activeUserScope) throw new Error('OFFLINE_SCOPE_CHANGED');
  if (changedScopes.has(scope)) throw new Error('OFFLINE_DB_VERSION_CHANGED');
  if (dbPromise !== opening) throw new Error('OFFLINE_SCOPE_CHANGED');
  return database;
}

// Basic helpers
export const setUserScope = async (userId?: string) => {
  const nextScope = userId ? encodeURIComponent(userId) : 'guest';
  if (nextScope === activeUserScope) return;
  const previous = dbPromise;
  dbPromise = null;
  activeUserScope = nextScope;
  clearTimeout(syncTimer);
  notifyQueue();
  if (previous) {
    try { (await previous).close(); } catch { /* ignore a failed open */ }
  }
};

export const initDB = async (userId?: string | null) => {
  await openDb(userId);
};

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
    const tx = idb.transaction('clients', 'readwrite');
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
    const tx = idb.transaction(['clients', 'queue'], 'readwrite');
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
    const tx = idb.transaction(['clients', 'quotes'], 'readwrite');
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
    const tx = db.transaction(['clients', 'quotes', 'queue'], 'readwrite');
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
    const tx = idb.transaction('quotes', 'readwrite');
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
    const tx = db.transaction(['quotes', 'queue'], 'readwrite');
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
    const tx = idb.transaction('quotes', 'readwrite');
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
    const tx = db.transaction(['quotes', 'queue'], 'readwrite');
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
export async function cacheSettingsIfQueueEmpty(settings: import('../../types').CompanySettings, userId: string, revision: number) {
  const db = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(['settings', 'queue'], 'readwrite');
    let saved = false;
    const count = tx.objectStore('queue').count();
    count.onsuccess = () => {
      if (count.result === 0 && revision === settingsRevision) {
        tx.objectStore('settings').put({ id: 'main', data: settings });
        saved = true;
      }
    };
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => reject(tx.error ?? new Error('Aggiornamento locale annullato'));
  });
}

// Replace entire clients + quotes stores with remote authoritative copy.
// This is used when the app fetches remote data and wants the local DB to mirror it.
// Replace both stores atomically. Keep local-only photo data for matching references.
export const replaceClientsAndQuotes = async (remoteClients: Client[], userId?: string | null, isCurrent = () => true) => {
  const idb = await openDb(userId);
  return new Promise<boolean>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes', 'queue'], 'readwrite');
    const clients = tx.objectStore('clients');
    const quotes = tx.objectStore('quotes');
    let replaced = false;
    tx.oncomplete = () => resolve(replaced);
    tx.onabort = () => reject(tx.error ?? new Error('Aggiornamento locale annullato'));
    const queueCount = tx.objectStore('queue').count();
    queueCount.onsuccess = () => {
      if (queueCount.result || !isCurrent()) return;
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
          replaced = true;
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    };
  });
};

function notifyQueue() {
  window.dispatchEvent(new Event('myllo:queue'));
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
    const tx = idb.transaction('queue', 'readwrite');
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
      if (!cursor) {
        resolve(entries);
        return;
      }
      entries.push({ key: cursor.primaryKey, value: cursor.value });
      cursor.continue();
    };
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
    const tx = idb.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

async function acknowledgeCreatedQuote(key: IDBValidKey, quoteId: string, quoteNumber: string | number | undefined, userId: string) {
  const db = await openDb(userId);
  const number = quoteNumber == null ? undefined : String(quoteNumber);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes', 'queue'], 'readwrite');
    tx.oncomplete = () => resolve();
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

// Helper: read all queue entries (key + value) in a short readonly cursor transaction
const getQueueEntries = async (userId?: string | null): Promise<{ key: IDBValidKey; value: any }[]> => {
  const idb = await openDb(userId);
  return new Promise((resolve, reject) => {
    const tx = idb.transaction('queue', 'readonly');
    const store = tx.objectStore('queue');
    const items: { key: IDBValidKey; value: any }[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(items);
        return;
      }
      items.push({ key: cursor.primaryKey, value: cursor.value });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
};

// Process queue: fetch all entries first, then execute remote operations one by one (outside the cursor transaction).
// Local snapshot and its pending upload must commit together.
export async function stageQuote(clientId: string, quote: Quote, userId?: string | null) {
  const db = await openDb(userId);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['quotes','queue'], 'readwrite');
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

let syncTimer: ReturnType<typeof setTimeout>;
let tail = Promise.resolve();
export function processQueue(userId?: string) {
  const next = tail.then(() => replay(userId)).finally(notifyQueue);
  tail = next.catch(() => undefined);
  return next;
}

export function scheduleSync(userId: string) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    void processQueue(userId).catch(() => console.warn('Sincronizzazione in sospeso'));
  }, 400);
}

const replay = async (userId?: string) => {
  if (!navigator.onLine) return;

  const scope = activeUserScope;
  if (!userId || encodeURIComponent(userId) !== scope) return;
  const entries = await getQueueEntries(userId);

  for (const entry of entries) {
    if (activeUserScope !== scope) return;
    const { key, value } = entry;
    const { type, payload } = value;

    // If no userId and operation requires auth, skip
    if (!userId && ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings'].includes(type)) {
      continue;
    }

    try {
      if (type === 'createClient') {
        await remoteDb.createClient(payload.client, userId!);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else if (type === 'updateClient') {
        await remoteDb.updateClient(payload.client, userId!);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else if (type === 'deleteClient') {
        await remoteDb.deleteClient(payload.clientId, userId!);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else if (type === 'createQuote') {
        const created = await remoteDb.createQuote(payload.clientId, payload.quote, userId!);
        if (activeUserScope === scope) await acknowledgeCreatedQuote(key, payload.quote.id, created?.quote_number, userId!);
      } else if (type === 'updateQuote') {
        await remoteDb.updateQuote(payload.quote, userId!);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else if (type === 'deleteQuote') {
        await remoteDb.deleteQuote(payload.quoteId, userId!);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else if (type === 'upsertCompanySettings') {
        await remoteDb.upsertCompanySettings(userId!, payload.settings);
        if (activeUserScope === scope) await clearQueueItem(key, userId);
      } else {
        // Preserve unknown operations for a newer client or manual recovery.
        console.warn('[offline] operazione in coda non riconosciuta; mantenuta', type);
        break;
      }
    } catch (err) {
      // Leave the queue item to retry later.
      // eslint-disable-next-line no-console
      console.warn('[offline] sync operation failed, will retry later', type, err);
      break; // Preserve ordering when later operations depend on this one.
    }
  }
};

