/**
 * Undo window for deletions (#50). A confirmed deletion is hidden at once but
 * only handed to `commit` (the durable outbox) when the window ends, or earlier
 * when the page is going away. `undo` inside the window drops it: nothing was
 * staged, so the previous state is restored exactly.
 *
 * Fail-safe by construction: if the page dies before `commit` runs, the record
 * is simply still there on the next load. A deletion can be delayed, never
 * half-applied.
 */
export const UNDO_WINDOW_MS = 8000;

export interface DeferredDeletions {
  /** Starts the window. A key already pending is left untouched (returns false). */
  schedule(key: string, commit: () => Promise<void>): boolean;
  /** Cancels a pending deletion; false when it was already committed or unknown. */
  undo(key: string): boolean;
  /** Commits every pending deletion now (page hidden/closed, unmount). */
  flush(): Promise<void>;
  has(key: string): boolean;
  readonly size: number;
  /** Drops every pending deletion without committing (scope change). */
  dispose(): void;
}

interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = { set: (cb, ms) => setTimeout(cb, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };

export function createDeferredDeletions(windowMs = UNDO_WINDOW_MS, timers: Timers = realTimers): DeferredDeletions {
  const pending = new Map<string, { handle: unknown; commit: () => Promise<void> }>();
  // Commit exactly once: removed from the map before running, so a timer and a
  // pagehide flush racing for the same entry cannot both stage it.
  const run = (key: string): Promise<void> => {
    const entry = pending.get(key);
    if (!entry) return Promise.resolve();
    pending.delete(key);
    timers.clear(entry.handle);
    return entry.commit();
  };
  return {
    schedule(key, commit) {
      if (pending.has(key)) return false;
      const handle = timers.set(() => { void run(key).catch(() => undefined); }, windowMs);
      pending.set(key, { handle, commit });
      return true;
    },
    undo(key) {
      const entry = pending.get(key);
      if (!entry) return false;
      timers.clear(entry.handle);
      pending.delete(key);
      return true;
    },
    async flush() {
      await Promise.allSettled([...pending.keys()].map(run));
    },
    has: key => pending.has(key),
    get size() { return pending.size; },
    dispose() {
      for (const entry of pending.values()) timers.clear(entry.handle);
      pending.clear();
    },
  };
}
