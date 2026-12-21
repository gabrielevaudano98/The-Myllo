// Anonymous outcome and duration of the sign-in phases (#17), sent to api/auth-events.ts.
// Only the closed vocabulary below leaves the device: never an address, password, token,
// code, URL or error message.
export const AUTH_PHASES = ['login', 'register', 'verify', 'resend', 'forgot', 'magic', 'reset', 'social', 'session'] as const;
export const AUTH_OUTCOMES = ['ok', 'invalid_credentials', 'not_verified', 'invalid_code', 'expired', 'rate_limited',
  'origin', 'timeout', 'offline', 'network', 'provider_error', 'cancelled'] as const;
export type AuthPhase = typeof AUTH_PHASES[number];
export type AuthOutcome = typeof AUTH_OUTCOMES[number];

const ENDPOINT = '/api/auth-events';
const MAX_MS = 600_000;

const BY_CODE: Record<string, AuthOutcome> = {
  INVALID_EMAIL_OR_PASSWORD: 'invalid_credentials', INVALID_PASSWORD: 'invalid_credentials',
  USER_NOT_FOUND: 'invalid_credentials', USER_ALREADY_EXISTS: 'invalid_credentials',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'invalid_credentials', PASSWORD_TOO_SHORT: 'invalid_credentials',
  EMAIL_NOT_VERIFIED: 'not_verified', INVALID_OTP: 'invalid_code',
  OTP_EXPIRED: 'expired', INVALID_TOKEN: 'expired', TOKEN_EXPIRED: 'expired', SESSION_EXPIRED: 'expired',
  TOO_MANY_ATTEMPTS: 'rate_limited', TOO_MANY_REQUESTS: 'rate_limited',
  INVALID_ORIGIN: 'origin', MISSING_OR_NULL_ORIGIN: 'origin',
  ACCESS_DENIED: 'cancelled', ACCOUNT_NOT_LINKED: 'provider_error',
};

/** Maps a Better Auth error (or its absence) to an outcome. */
export function outcomeOf(error?: { code?: string; status?: number } | null): AuthOutcome {
  if (!error) return 'ok';
  const code = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  if (Object.prototype.hasOwnProperty.call(BY_CODE, code)) return BY_CODE[code];
  const status = typeof error.status === 'number' ? error.status : 0;
  if (status === 429) return 'rate_limited';
  if (status === 408 || status === 504) return 'timeout';
  if (status) return 'provider_error';
  return globalThis.navigator?.onLine === false ? 'offline' : 'network';
}

function optedOut(): boolean {
  const nav = globalThis.navigator as (Navigator & { globalPrivacyControl?: boolean }) | undefined;
  const dnt = nav?.doNotTrack ?? (globalThis as { doNotTrack?: string }).doNotTrack;
  return nav?.globalPrivacyControl === true || dnt === '1' || dnt === 'yes';
}

let attempt = '';
/** Random per page load, kept in memory only. The "a" prefix stops the log redactor reading digits as a phone number. */
function attemptId(): string {
  if (!attempt) attempt = 'a' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  return attempt;
}

/** Vite inlines the flag; outside a bundle (tests, node) it is absent and nothing is sent. The cast
 * keeps this file compilable without Vite types, as api/auth-events.ts imports it. */
const isProduction = () => (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD === true;

/** Starts timing a phase; the returned function reports its outcome once. Never throws. */
export function startAuthPhase(phase: AuthPhase): (outcome: AuthOutcome) => void {
  const started = Date.now();
  let done = false;
  return outcome => {
    try {
      if (done || !isProduction() || optedOut()) return;
      if (!AUTH_PHASES.includes(phase) || !AUTH_OUTCOMES.includes(outcome)) return;
      done = true;
      const ms = Math.min(MAX_MS, Math.max(0, Math.round((Date.now() - started) / 50) * 50));
      // A plain string body: every browser accepts it in sendBeacon.
      const body = JSON.stringify({ attempt: attemptId(), phase, outcome, ms });
      if (globalThis.navigator?.sendBeacon?.(ENDPOINT, body)) return;
      void fetch(ENDPOINT, { method: 'POST', body, keepalive: true, credentials: 'omit', cache: 'no-store' }).catch(() => {});
    } catch {
      // Telemetry must never affect signing in.
    }
  };
}
