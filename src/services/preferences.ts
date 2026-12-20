/**
 * Optional UI preferences (theme etc.). Never document data. Every storage call is
 * isolated: if the browser denies or breaks getItem/setItem/removeItem, an in-memory
 * map keeps the preference for the session and startup is never blocked.
 */
const memory = new Map<string, string>();

function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function getPreference(key: string): string | null {
  try {
    const value = storage()?.getItem(key);
    if (typeof value === 'string') return value;
  } catch { /* fall back to session memory */ }
  return memory.get(key) ?? null;
}

export function setPreference(key: string, value: string): boolean {
  memory.set(key, value);
  try {
    const s = storage();
    if (!s) return false;
    s.setItem(key, value);
    return true;
  } catch { return false; }
}

export function removePreference(key: string): boolean {
  memory.delete(key);
  try {
    const s = storage();
    if (!s) return false;
    s.removeItem(key);
    return true;
  } catch { return false; }
}

export function resetPreferenceMemory(): void { memory.clear(); }
