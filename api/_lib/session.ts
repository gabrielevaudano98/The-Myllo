// Shared session check for authenticated API routes (hardening).
// The bearer token is forwarded to the data API, which is the authority that
// accepts or rejects it. Tokens are never logged.

import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from './limits.ts';

export type SessionHeaders = Record<string, string | string[] | undefined>;

export const bearerToken = (headers: SessionHeaders | undefined): string | null => {
  const header = headers?.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  return value?.startsWith('Bearer ') && value.length > 'Bearer '.length ? value : null;
};

const decodeClaims = (authorization: string): { sub?: unknown; exp?: unknown } | null => {
  try {
    const payload = authorization.slice('Bearer '.length).split('.')[1];
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

/** Returns a stable user id for an authenticated, non-expired session, or null. */
export const verifySession = async (authorization: string, dataApiUrl: string): Promise<string | null> => {
  const claims = decodeClaims(authorization);
  if (typeof claims?.exp === 'number' && claims.exp * 1000 < Date.now()) return null;
  try {
    const url = new URL(`${dataApiUrl.replace(/\/$/, '')}/clients`);
    url.searchParams.set('select', 'id');
    url.searchParams.set('limit', '1');
    const response = await fetchWithTimeout(url, { headers: { Authorization: authorization, Accept: 'application/json' } }, DATA_API_TIMEOUT_MS);
    if (!response.ok) return null;
  } catch {
    return null;
  }
  return typeof claims?.sub === 'string' && claims.sub ? claims.sub : 'session';
};

/** True when the token carries an `exp` in the past; the data API remains the authority for everything else. */
export const isExpiredToken = (authorization: string): boolean => {
  const claims = decodeClaims(authorization);
  return typeof claims?.exp === 'number' && claims.exp * 1000 < Date.now();
};

/** Stable per-user key for rate limiting; call only after the data API accepted the token. */
export const rateLimitKey = (authorization: string): string => {
  const claims = decodeClaims(authorization);
  return typeof claims?.sub === 'string' && claims.sub ? claims.sub : 'session';
};
