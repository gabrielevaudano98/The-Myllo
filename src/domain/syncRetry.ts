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

/**
 * Code of a create whose replay found the same id, for the same owner, already
 * on the server with different content (#29): typically an earlier attempt
 * committed without its response reaching the device and the record was then
 * changed elsewhere. Blocked as a conflict; the user chooses which copy wins.
 */
export const CREATE_CONTENT_CONFLICT = 'MYLLO_CREATE_CONTENT_CONFLICT';

/** Code of an operation refused because the server copy changed after it was based (#30). */
export const REVISION_CONFLICT = 'MYLLO_REVISION_CONFLICT';

export type BlockReason = 'validation' | 'forbidden' | 'not-found' | 'conflict' | 'rejected';
export type RemoteFailure =
  | { kind: 'auth'; code?: string }
  | { kind: 'transient'; code?: string; retryAfterAt?: number }
  | { kind: 'permanent'; reason: BlockReason; code?: string };

const pick = (error: any, field: 'status' | 'code'): unknown =>
  error?.[field] ?? error?.error?.[field] ?? error?.cause?.[field] ?? (field === 'status' ? error?.statusCode ?? error?.response?.status : undefined);

/** Persisted deadlines may come from older builds or restored data. */
export const validRetryDeadline = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

/** Retry-After is either delay-seconds or an HTTP-date. Never store raw response metadata. */
export function parseRetryAfter(value: unknown, now: number): number | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  // Avoid ambiguous date strings (e.g. "1.5", which Date.parse may accept).
  const httpDate = /^(?:[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]+, \d{2}-[A-Za-z]{3}-\d{2} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]{3} [A-Za-z]{3} [ \d]\d \d{2}:\d{2}:\d{2} \d{4})$/;
  const at = /^\d+$/.test(text) ? now + Number(text) * 1000 : httpDate.test(text) ? Date.parse(text) : NaN;
  return validRetryDeadline(at) && at > now ? at : undefined;
}

type RetryMetadata = { retryAfter?: unknown; headers?: { get?: (key: string) => unknown };
  response?: { headers?: { get?: (key: string) => unknown } }; error?: { retryAfter?: unknown }; cause?: { retryAfter?: unknown } };

function retryAfterValue(input: unknown): unknown {
  const error = input as RetryMetadata | null | undefined;
  // Some adapters expose a readable Fetch Headers; others preserve only an
  // explicit retryAfter value. Do not inspect payload details or messages.
  for (const headers of [error?.response?.headers, error?.headers]) {
    if (typeof headers?.get === 'function') {
      const value = headers.get('Retry-After');
      if (value != null) return value;
    }
  }
  return error?.retryAfter ?? error?.error?.retryAfter ?? error?.cause?.retryAfter;
}

export function classifyRemoteError(error: unknown, now: number = Date.now()): RemoteFailure {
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
  if (status === 408 || status === 425 || status === 429 || (status != null && status >= 500)) {
    const retryAfterAt = parseRetryAfter(retryAfterValue(error), now);
    return { kind: 'transient', ...withCode, ...(retryAfterAt === undefined ? {} : { retryAfterAt }) };
  }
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

/**
 * #55: the server refused the operation for permission (HTTP 403, RLS/privilege 42501), e.g. a
 * Collaboratore saving what only the Titolare may change. No retry by this user can succeed, so the
 * replay drops it with a notice instead of blocking the queue. A missing identity is not a refusal.
 */
export function isPermissionRefusal(error: unknown, failure: RemoteFailure = classifyRemoteError(error)): boolean {
  if (failure.kind !== 'permanent' || failure.reason !== 'forbidden') return false;
  const message = typeof (error as any)?.message === 'string' ? (error as any).message : '';
  return !/NOT_AUTHENTICATED|not authenticated/i.test(message);
}

/** Italian notice shown when a refused operation is dropped (#55). `label` is what the user typed as a title. */
export function permissionNotice(label?: string): string {
  const what = label?.trim() ? `«${label.trim().slice(0, 80)}»` : 'Una modifica';
  return `${what} non è stata salvata: il tuo ruolo non lo permette. Chiedi al titolare dell’impresa.`;
}

export const BACKOFF_BASE_MS = 5_000;
export const BACKOFF_MAX_MS = 15 * 60_000;

/** Delay before attempt `attempts + 1`: exponential, capped, with "equal jitter" in [d/2, d]. */
export function backoffDelay(attempts: number, random: () => number = Math.random): number {
  const exponent = Math.min(Math.max(attempts, 1) - 1, 20);
  const delay = Math.min(BACKOFF_BASE_MS * 2 ** exponent, BACKOFF_MAX_MS);
  return Math.round(delay / 2 + (delay / 2) * Math.min(Math.max(random(), 0), 1));
}

/** A remote call that never answers must not keep the replay "syncing" forever (#47). */
export const REMOTE_CALL_TIMEOUT_MS = 30_000;

/**
 * Rejects with a `TimeoutError` (classified as transient: the entry stays queued and is retried with backoff)
 * when `task` has not settled within `ms`. The underlying request is not cancelled; every replayed
 * operation is idempotent by id, so a late success followed by a retry is reconciled, not duplicated.
 */
export function withDeadline<T>(task: Promise<T>, ms: number = REMOTE_CALL_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Remote request timed out'), { name: 'TimeoutError' })), ms);
  });
  return Promise.race([task, deadline]).finally(() => clearTimeout(timer));
}
