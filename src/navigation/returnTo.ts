// Where to reopen the workspace after sign-in (#4). The destination travels in our own
// callback URL (`?return=/preventivi/…`), so anybody can write it: only a route the workspace
// recognises is accepted, rebuilt from its parsed form and never used as a URL.
import { formatRoute, parseHash } from './routes.ts';

export const RETURN_PARAM = 'return';
const MAX_LENGTH = 256;

/** Hash (`#/…`) of an accepted destination; null for Home, unknown routes and anything else. */
export function safeReturn(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > MAX_LENGTH) return null;
  try {
    const route = parseHash('#' + value);
    if (!route || route.name === 'home' || route.name === 'not-found') return null;
    // The invite token never travels in the sign-in callback: it waits in sessionStorage.
    return formatRoute(route.name === 'invite' ? { name: 'invite', token: '' } : route);
  } catch { return null; }
}

/** Adds the screen named by `hash` to a sign-in callback URL; unchanged when there is nothing to reopen. */
export function withReturn(url: string, hash: string): string {
  const destination = safeReturn(hash.slice(1));
  if (!destination) return url;
  const target = new URL(url);
  target.searchParams.set(RETURN_PARAM, destination.slice(1));
  return target.href;
}

/**
 * Address without the return parameter and with its destination as the hash. Null when the
 * parameter is absent. A refused destination is dropped: the workspace opens on Home.
 */
export function takeReturn(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has(RETURN_PARAM)) return null;
  const destination = safeReturn(url.searchParams.get(RETURN_PARAM));
  url.searchParams.delete(RETURN_PARAM);
  return url.pathname + url.search + (destination ?? '');
}
