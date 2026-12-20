// Pure undo/redo history for local edits of a single quote. Snapshots are plain
// immutable values; the caller applies a returned snapshot through its normal save path.
export const COALESCE_MS = 1000;
const LIMIT = 100;

export interface HistoryState<T> {
  past: T[];
  future: T[];
  /** Field being typed into; consecutive edits of the same key within COALESCE_MS share one step. */
  lastKey: string | null;
  lastAt: number;
}

export const emptyHistory = <T>(): HistoryState<T> => ({ past: [], future: [], lastKey: null, lastAt: 0 });
export const canUndo = <T>(h: HistoryState<T>) => h.past.length > 0;
export const canRedo = <T>(h: HistoryState<T>) => h.future.length > 0;

/** Records an edit made from `before`. A null key never coalesces. */
export function recordEdit<T>(h: HistoryState<T>, before: T, key: string | null, now: number): HistoryState<T> {
  if (key !== null && key === h.lastKey && h.past.length > 0 && now - h.lastAt <= COALESCE_MS) {
    return { ...h, future: [], lastAt: now };
  }
  return { past: [...h.past, before].slice(-LIMIT), future: [], lastKey: key, lastAt: now };
}

export function undo<T>(h: HistoryState<T>, current: T): { state: HistoryState<T>; snapshot: T } | null {
  if (!h.past.length) return null;
  const snapshot = h.past[h.past.length - 1];
  return { snapshot, state: { past: h.past.slice(0, -1), future: [...h.future, current], lastKey: null, lastAt: 0 } };
}

export function redo<T>(h: HistoryState<T>, current: T): { state: HistoryState<T>; snapshot: T } | null {
  if (!h.future.length) return null;
  const snapshot = h.future[h.future.length - 1];
  return { snapshot, state: { past: [...h.past, current], future: h.future.slice(0, -1), lastKey: null, lastAt: 0 } };
}

type Row = { id: string } & Record<string, unknown>;

/** "id:field" when exactly one field of one row changed (typing); otherwise null. */
export function changeKey(before: readonly Row[] | undefined, after: readonly Row[] | undefined): string | null {
  if (!before || !after || before.length !== after.length) return null;
  let key: string | null = null;
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = after[i];
    if (a === b) continue;
    if (a.id !== b.id) return null;
    for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (Object.is(a[field], b[field])) continue;
      if (key !== null) return null;
      key = `${a.id}:${field}`;
    }
  }
  return key;
}
