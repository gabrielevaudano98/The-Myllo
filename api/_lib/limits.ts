// Cost and time limits shared by the privileged API routes (#31).
// Best effort: serverless instances do not share memory, so the sliding window
// limits bursts per instance and is not a global guarantee. The durable guards
// are the provider idempotency key (send-quote) and the size caps in each route.

export const createRateLimiter = (max: number, windowMs: number) => {
  const hits = new Map<string, number[]>();
  /** Returns 0 when the call may proceed, otherwise the seconds to wait. */
  const take = (userId: string, now = Date.now()): number => {
    const recent = (hits.get(userId) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(userId, recent);
      return Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    }
    recent.push(now);
    hits.set(userId, recent);
    if (hits.size > 5000) for (const [key, times] of hits) if (!times.some((t) => now - t < windowMs)) hits.delete(key);
    return 0;
  };
  return { take, reset: () => hits.clear() };
};

/** fetch that gives up after `ms`: a hung upstream must not hold a paid function invocation open. */
export const fetchWithTimeout = (input: string | URL, init: RequestInit = {}, ms = 10_000): Promise<Response> =>
  fetch(input, { ...init, signal: AbortSignal.timeout(ms) });

export const DATA_API_TIMEOUT_MS = 8_000;
export const PROVIDER_TIMEOUT_MS = 25_000;
