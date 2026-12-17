// Lightweight IndexedDB helper + sync queue for offline-first support.
// Stores: clients, quotes, settings, queue
// Queue entries are objects: { id(auto), type: string, payload: any, ts: number }

import * as remoteDb from './db'; // used only in some helper flows if needed (not required here)

const DB_NAME_PREFIX = 'the_myllo_offline_';
const DB_VERSION = 1;
let activeUserScope = 'guest';
let dbPromise: Promise<IDBDatabase> | null = null;
let onlineHandler: ((e?: any) => void) | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(`${DB_NAME_PREFIX}${activeUserScope}`, DB_VERSION);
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('[offline] db blocked');
  });
  return dbPromise;
}

// Basic helpers
export const setUserScope = async (userId?: string) => {
  const nextScope = userId ? encodeURIComponent(userId) : 'guest';
  if (nextScope === activeUserScope) return;
  if (dbPromise) {
    try { (await dbPromise).close(); } catch { /* ignore a failed open */ }
  }
  dbPromise = null;
  activeUserScope = nextScope;
};

export const initDB = async () => {
  await openDb();
};

// Clients / Quotes / Settings helpers
export const getAllClientsWithQuotes = async (): Promise<any[]> => {
  const idb = await openDb();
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
          byClient[cid].push(q.quote_data || q.quote_data);
        });

        const result = clients.map((c: any) => ({
          info: {
            id: c.id,
            name: c.name || '',
            address: c.address || '',
            city: c.city || '',
            zip: c.zip || '',
            province: c.province || '',
            taxId: c.tax_id || '',
            email: c.email || '',
            phone: c.phone || '',
            createdAt: c.createdAt || c.created_at || new Date().toISOString(),
            pdfLanguage: c.pdf_language || 'it'
          },
          quotes: (byClient[c.id] || []).map((q: any) => q || { id: undefined, date: '', rooms: [], discount: 0, totalCost: 0 })
        }));
        resolve(result);
      };
    };
  });
};

export const saveClient = async (client: any) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('clients', 'readwrite');
    const store = tx.objectStore('clients');
    store.put(client);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

export const deleteClient = async (clientId: string) => {
  const idb = await openDb();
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

export const saveQuote = async (clientId: string, quote: any) => {
  const idb = await openDb();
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

export const deleteQuote = async (quoteId: string) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('quotes', 'readwrite');
    const store = tx.objectStore('quotes');
    store.delete(quoteId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

export const getSettings = async (): Promise<any> => {
  const idb = await openDb();
  return new Promise<any>((resolve, reject) => {
    const tx = idb.transaction('settings', 'readonly');
    const store = tx.objectStore('settings');
    const req = store.get('main');
    req.onsuccess = () => resolve(req.result ? req.result.data : null);
    req.onerror = () => reject(req.error);
  });
};

export const saveSettings = async (data: any) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('settings', 'readwrite');
    const store = tx.objectStore('settings');
    store.put({ id: 'main', data });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Replace entire clients + quotes stores with remote authoritative copy.
// This is used when the app fetches remote data and wants the local DB to mirror it.
export const replaceClientsAndQuotes = async (remoteClients: any[]) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(['clients', 'quotes'], 'readwrite');
    const clientsStore = tx.objectStore('clients');
    const quotesStore = tx.objectStore('quotes');

    // clear both stores
    const clearClientsReq = clientsStore.clear();
    const clearQuotesReq = quotesStore.clear();

    clearClientsReq.onerror = () => reject(clearClientsReq.error);
    clearQuotesReq.onerror = () => reject(clearQuotesReq.error);

    // after clearing, add new entries
    tx.oncomplete = () => {
      // Re-open a new transaction for insertion to ensure consistent state across browsers.
      openDb().then((db) => {
        const tx2 = db.transaction(['clients', 'quotes'], 'readwrite');
        const cs = tx2.objectStore('clients');
        const qs = tx2.objectStore('quotes');

        try {
          for (const c of remoteClients) {
            const info = c.info || {};
            cs.put({
              id: info.id,
              name: info.name,
              address: info.address,
              city: info.city,
              zip: info.zip,
              province: info.province,
              tax_id: info.taxId,
              email: info.email,
              phone: info.phone,
              createdAt: info.createdAt,
              pdf_language: info.pdfLanguage || 'it'
            });
            const qlist = c.quotes || [];
            for (const q of qlist) {
              qs.put({
                id: q.id,
                client_id: info.id,
                quote_data: q
              });
            }
          }
        } catch (e) {
          // ignore individual put errors but ensure tx finalization
          // eslint-disable-next-line no-console
          console.warn('[offline] replaceClientsAndQuotes insertion warning', e);
        }

        tx2.oncomplete = () => resolve();
        tx2.onerror = () => reject(tx2.error);
        tx2.onabort = () => reject(tx2.error);
      }).catch(reject);
    };

    // For some implementations, oncomplete of clears triggers immediately; to be safe, set a fallback timeout
    // but the primary path is tx.oncomplete above.
    setTimeout(() => {
      // nothing; keep the original flow
    }, 0);
  });
};

// Queue helpers
export const enqueueOperation = async (op: { type: string; payload: any; ts?: number }) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    store.add({ ...op, ts: op.ts || Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Return array of queue entries including their keys (safe to use outside a long-lived transaction)
export const peekQueue = async (): Promise<{ key: IDBValidKey; value: any }[]> => {
  const idb = await openDb();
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

export const clearQueueItem = async (key: IDBValidKey) => {
  const idb = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = idb.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Helper: read all queue entries (key + value) in a short readonly cursor transaction
const getQueueEntries = async (): Promise<{ key: IDBValidKey; value: any }[]> => {
  const idb = await openDb();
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
export const processQueue = async (userId?: string) => {
  if (!navigator.onLine) return;

  const scope = activeUserScope;
  if (!userId || encodeURIComponent(userId) !== scope) return;
  const entries = await getQueueEntries();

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
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'updateClient') {
        await remoteDb.updateClient(payload.client, userId!);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'deleteClient') {
        await remoteDb.deleteClient(payload.clientId, userId!);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'createQuote') {
        await remoteDb.createQuote(payload.clientId, payload.quote, userId!);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'updateQuote') {
        await remoteDb.updateQuote(payload.quote, userId!);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'deleteQuote') {
        await remoteDb.deleteQuote(payload.quoteId, userId!);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else if (type === 'upsertCompanySettings') {
        await remoteDb.upsertCompanySettings(userId!, payload.settings);
        if (activeUserScope === scope) await clearQueueItem(key);
      } else {
        // Unknown operation -> remove to avoid infinite loop
        if (activeUserScope === scope) await clearQueueItem(key);
      }
    } catch (err) {
      // Leave the queue item to retry later.
      // eslint-disable-next-line no-console
      console.warn('[offline] sync operation failed, will retry later', type, err);
      break; // Preserve ordering when later operations depend on this one.
    }
  }
};

// Start/stop auto-sync handlers
export const startAutoSync = (getUserId: () => string | undefined) => {
  if (onlineHandler) return; // already started
  onlineHandler = () => {
    const uid = getUserId();
    if (navigator.onLine) {
      processQueue(uid).catch((e) => {
        // eslint-disable-next-line no-console
        console.warn('[offline] processQueue failed', e);
      });
    }
  };
  window.addEventListener('online', onlineHandler);
  // also attempt immediate sync
  onlineHandler();
};

export const stopAutoSync = () => {
  if (!onlineHandler) return;
  window.removeEventListener('online', onlineHandler);
  onlineHandler = null;
};