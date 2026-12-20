/** Recovery for a tab opened before a deploy: its lazy chunks no longer exist on the server. */
const FLAG = 'myllo:chunk-reload';
const WINDOW_MS = 60_000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /ChunkLoadError|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(text);
}

function storage(): Store | undefined {
  try { return globalThis.sessionStorage; } catch { return undefined; }
}

/** True when a reload was already attempted very recently, so another one would risk a loop. */
export function reloadAlreadyTried(store: Store | undefined = storage(), now = Date.now()): boolean {
  const last = Number(store?.getItem(FLAG));
  return Number.isFinite(last) && last > 0 && now - last < WINDOW_MS;
}

/** Reload at most once per window. Drafts live in IndexedDB, so nothing is lost. Returns whether it reloaded. */
export function reloadForNewVersion(
  reload: () => void = () => globalThis.location.reload(),
  store: Store | undefined = storage(),
  now = Date.now(),
): boolean {
  if (reloadAlreadyTried(store, now)) return false;
  try { store?.setItem(FLAG, String(now)); } catch { /* guard is best effort */ }
  reload();
  return true;
}

/** Wrap a lazy factory so chunk failures are recognisable and a transient failure is retried once. */
export function importWithRetry<T>(factory: () => Promise<T>): Promise<T> {
  return factory().catch(() => factory());
}
