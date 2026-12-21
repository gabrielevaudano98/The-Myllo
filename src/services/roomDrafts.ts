// Local, per-account drafts of a room being measured. Drafts live in their own
// IndexedDB database and are never part of a quote: totals and PDFs read only
// quote.rooms, so a draft cannot leak into them.
import type { CalculatedRoom } from '../../types';

export interface RoomDraft {
  key: string;
  userId: string;
  quoteId: string;
  roomId: string;
  savedAt: number;
  room: CalculatedRoom;
}

export interface KeyedStorage<T extends { key: string }> {
  get(key: string): Promise<T | undefined>;
  put(draft: T): Promise<void>;
  delete(key: string): Promise<void>;
}
export type DraftStorage = KeyedStorage<RoomDraft>;

export const DRAFT_DEBOUNCE_MS = 800;

export const roomDraftKey = (userId: string, quoteId: string, roomId?: string | null) =>
  JSON.stringify([userId, quoteId, roomId || 'new']);

const DB_NAME = 'the_myllo_room_drafts';
const STORE = 'drafts';

let dbPromise: Promise<IDBDatabase> | null = null;
const openDb = () => {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
};
const run = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
};

/** Shared by room drafts and by work kept when the session ends (sessionDrafts.ts). */
export const idbStorage: KeyedStorage<{ key: string }> = {
  get: key => run<{ key: string } | undefined>('readonly', s => s.get(key)),
  put: draft => run('readwrite', s => s.put(draft)).then(() => undefined),
  delete: key => run('readwrite', s => s.delete(key)).then(() => undefined),
};
export const idbDraftStorage = idbStorage as DraftStorage;

export async function loadRoomDraft(storage: DraftStorage, userId: string, quoteId: string, roomId?: string | null): Promise<RoomDraft | null> {
  const key = roomDraftKey(userId, quoteId, roomId);
  const draft = await storage.get(key);
  // Defensive: never surface a record that does not belong to this account.
  return draft && draft.userId === userId && draft.key === key ? draft : null;
}

export async function saveRoomDraft(storage: DraftStorage, userId: string, quoteId: string, roomId: string | null | undefined, room: CalculatedRoom, now = Date.now()): Promise<void> {
  await storage.put({ key: roomDraftKey(userId, quoteId, roomId), userId, quoteId, roomId: roomId || 'new', savedAt: now, room });
}

export const discardRoomDraft = (storage: DraftStorage, userId: string, quoteId: string, roomId?: string | null) =>
  storage.delete(roomDraftKey(userId, quoteId, roomId));

export interface DraftWriter { schedule(room: CalculatedRoom): void; flush(): Promise<void>; cancel(): void }

// Debounced writer: only the latest snapshot inside the window is written.
export function createDraftWriter(
  storage: DraftStorage, userId: string, quoteId: string, roomId: string | null | undefined,
  delay = DRAFT_DEBOUNCE_MS,
  // Wrapped, never `set: setTimeout`: called as timers.set() browsers throw «Illegal invocation».
  timers: { set: (fn: () => void, ms: number) => unknown; clear: (t: unknown) => void } = { set: (fn, ms) => setTimeout(fn, ms), clear: t => clearTimeout(t as ReturnType<typeof setTimeout>) },
): DraftWriter {
  let timer: unknown = null;
  let pending: CalculatedRoom | null = null;
  let inFlight: Promise<void> = Promise.resolve();
  let generation = 0;
  const write = () => {
    timer = null;
    const room = pending; pending = null;
    const gen = generation;
    if (room) {
      inFlight = inFlight.then(async () => {
        if (gen !== generation) return;
        await saveRoomDraft(storage, userId, quoteId, roomId, room).catch(() => {});
        // A cancel that raced with this put wins: remove what was just written.
        if (gen !== generation) await discardRoomDraft(storage, userId, quoteId, roomId).catch(() => {});
      });
    }
    return inFlight;
  };
  return {
    schedule(room) { pending = room; if (timer === null) timer = timers.set(() => { void write(); }, delay); },
    flush() { if (timer !== null) timers.clear(timer); return write(); },
    cancel() { if (timer !== null) timers.clear(timer); timer = null; pending = null; generation++; },
  };
}
