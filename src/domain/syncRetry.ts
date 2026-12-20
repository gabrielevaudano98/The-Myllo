// Classification of a failed remote replay (#29). Only the HTTP status, the
// PostgREST/Postgres error code and the error name/message shape are read:
// payloads are never inspected or persisted.
//
// - auth: the session expired; replay stops and the entry is left untouched.
// - transient: network, timeout, 408/425/429/5xx, server resource errors;
//   retried later with exponential backoff. Unknown failures are transient,
//   so no work is ever parked without evidence that the server rejected it.
// - permanent: the server rejected the request (validation, permission,
//   missing record, conflict); the entry is blocked until a manual retry.

export type BlockReason = 'validation' | 'forbidden' | 'not-found' | 'conflict' | 'rejected';
export type RemoteFailure =
  | { kind: 'auth'; code?: string }
  | { kind: 'transient'; code?: string }
  | { kind: 'permanent'; reason: BlockReason; code?: string };

const pick = (error: any, field: 'status' | 'code'): unknown =>
  error?.[field] ?? error?.error?.[field] ?? error?.cause?.[field] ?? (field === 'status' ? error?.statusCode ?? error?.response?.status : undefined);

export function classifyRemoteError(error: unknown): RemoteFailure {
  const rawStatus = pick(error, 'status');
  const status = typeof rawStatus === 'number' ? rawStatus : typeof rawStatus === 'string' && /^\d{3}$/.test(rawStatus) ? Number(rawStatus) : undefined;
  const rawCode = pick(error, 'code');
  const code = typeof rawCode === 'string' && rawCode ? rawCode : undefined;
  const name = typeof (error as any)?.name === 'string' ? (error as any).name : '';
  const message = typeof (error as any)?.message === 'string' ? (error as any).message : typeof error === 'string' ? error : '';
  const tag = code ?? (status != null ? String(status) : undefined);
  const withCode = tag ? { code: tag } : {};

  if (status === 401 || (code && /^(PGRST30[0-3]|28000|28P01)$/.test(code)) || /jwt expired|token (has )?expired|session expired/i.test(message)) {
    return { kind: 'auth', ...withCode };
  }
  if (status === 408 || status === 425 || status === 429 || (status != null && status >= 500)) return { kind: 'transient', ...withCode };
  // Postgres connection, transaction rollback, resources, operator intervention
  // and system errors; PostgREST could not reach the database.
  if (code && (/^(08|40|53|57|58)[0-9A-Z]{3}$/.test(code) || /^PGRST00\d$/.test(code))) return { kind: 'transient', ...withCode };
  if (name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError' ||
    /failed to fetch|network|timed? ?out|load failed|ECONN|socket|offline/i.test(message)) {
    return { kind: 'transient', ...withCode };
  }
  if (status === 403 || code === '42501') return { kind: 'permanent', reason: 'forbidden', ...withCode };
  if (status === 404 || status === 406 || code === 'PGRST116') return { kind: 'permanent', reason: 'not-found', ...withCode };
  if (status === 409 || (code && /^23[0-9A-Z]{3}$/.test(code))) return { kind: 'permanent', reason: 'conflict', ...withCode };
  if (status === 400 || status === 422 || (code && (/^(22|42)[0-9A-Z]{3}$/.test(code) || /^PGRST[12]\d\d$/.test(code)))) {
    return { kind: 'permanent', reason: 'validation', ...withCode };
  }
  if (status != null && status >= 400 && status < 500) return { kind: 'permanent', reason: 'rejected', ...withCode };
  return { kind: 'transient', ...withCode };
}

export const BACKOFF_BASE_MS = 5_000;
export const BACKOFF_MAX_MS = 15 * 60_000;

/** Delay before attempt `attempts + 1`: exponential, capped, with "equal jitter" in [d/2, d]. */
export function backoffDelay(attempts: number, random: () => number = Math.random): number {
  const exponent = Math.min(Math.max(attempts, 1) - 1, 20);
  const delay = Math.min(BACKOFF_BASE_MS * 2 ** exponent, BACKOFF_MAX_MS);
  return Math.round(delay / 2 + (delay / 2) * Math.min(Math.max(random(), 0), 1));
}
