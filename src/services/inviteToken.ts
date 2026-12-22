// The invitation token (#55, R-28) is a bearer secret. It arrives in the fragment (#/invito/<token>),
// is moved at once into sessionStorage (this tab only, so it survives the sign-in redirect) and
// removed from the address: it never reaches history state, the sign-in callback or a log.
const KEY = 'myllo.invite';
const HASH = /^#\/invito\/+([^?#]+)/;
const TOKEN = /^[A-Za-z0-9_-]{16,200}$/;

let memory: string | null = null; // used when storage is blocked
const listeners = new Set<(token: string | null) => void>();

export function pendingInvite(): string | null {
  try { return sessionStorage.getItem(KEY) ?? memory; } catch { return memory; }
}

function store(token: string | null) {
  memory = token;
  try { if (token) sessionStorage.setItem(KEY, token); else sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
  listeners.forEach(listener => listener(token));
}

/** Once accepted, expired, revoked, used or dismissed. */
export const clearInvite = () => store(null);

export function subscribeInvite(listener: (token: string | null) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Moves a token out of the address. A broken one is dropped, so an older invitation is not shown instead. */
export function captureInvite(): void {
  const match = HASH.exec(location.hash);
  if (!match) return;
  const token = match[1].replace(/\/+$/, '');
  history.replaceState(history.state, '', `${location.pathname}${location.search}#/invito`);
  store(TOKEN.test(token) ? token : null);
}

/** Call before the first render, so these listeners run before the workspace router's. */
export function installInviteCapture(): void {
  captureInvite();
  window.addEventListener('popstate', captureInvite);
  window.addEventListener('hashchange', captureInvite);
}
