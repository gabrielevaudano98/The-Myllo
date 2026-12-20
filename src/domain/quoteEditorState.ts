import type { CalculatedRoom, Quote } from '../../types.ts';
import { priced } from './quote.ts';

/** Adds the room or replaces the one with the same id, on the editor's current quote. */
export function upsertRoom(quote: Quote, room: CalculatedRoom): Quote {
  const exists = quote.rooms.some(item => item.id === room.id);
  return priced({ ...quote, rooms: exists ? quote.rooms.map(item => item.id === room.id ? room : item) : [...quote.rooms, room] });
}

/**
 * Chooses what the editor shows when a new stored copy arrives. While local edits are
 * unsaved (queued, in flight or failed) the local copy is the single source of truth:
 * an acknowledgement of an older write must never roll back a newer edit.
 */
export function reconcileIncoming(local: Quote, incoming: Quote, keepLocal: boolean): Quote {
  const source = keepLocal ? local : incoming;
  return priced({ ...source, quoteNumber: incoming.quoteNumber ?? source.quoteNumber });
}

export type WriterStatus = 'ready' | 'saving' | 'failed';

/**
 * Serialised writer for a document whose every write carries the full latest content.
 * Writes run one at a time in order; a queued write superseded by a newer one is skipped
 * (the newer one includes its changes) and resolves with the newer write's result.
 */
export function createLatestWriter<T>(persist: (value: T) => unknown | Promise<unknown>, onStatus?: (status: WriterStatus) => void) {
  let version = 0;
  let settledVersion = 0;
  let failed = false;
  let chain: Promise<unknown> = Promise.resolve();
  let latest: Promise<boolean> = Promise.resolve(true);

  const write = (value: T, persistWith: (value: T) => unknown | Promise<unknown> = persist): Promise<boolean> => {
    const v = ++version;
    onStatus?.('saving');
    const step = chain.then(async (): Promise<boolean | 'superseded'> => {
      if (v !== version) return 'superseded';
      let ok: boolean;
      try { ok = (await persistWith(value)) !== false; } catch { ok = false; }
      if (v === version) {
        settledVersion = v;
        failed = !ok;
        onStatus?.(ok ? 'ready' : 'failed');
      }
      return ok;
    });
    chain = step.catch(() => false);
    const result: Promise<boolean> = step.then(outcome => outcome === 'superseded' ? latest : outcome);
    latest = result;
    return result;
  };

  return {
    write,
    /** Resolves once every write queued so far has settled. */
    idle: () => chain.then(() => undefined),
    get version() { return version; },
    /** True while the newest write has not settled yet. */
    get pending() { return settledVersion !== version; },
    get failed() { return failed; },
    /** Local content differs from the stored one: either not yet written or rejected. */
    get unsaved() { return settledVersion !== version || failed; },
  };
}

export type LatestWriter<T> = ReturnType<typeof createLatestWriter<T>>;
