// Anonymous sign-in telemetry (#17). Unauthenticated by nature, so it accepts only a closed
// vocabulary and writes one log line per event. No IP, user agent or header is read for storage.
import { createRateLimiter } from './_lib/limits.ts';
import { createLogger } from '../src/services/logger.ts';
import { AUTH_PHASES, AUTH_OUTCOMES } from '../src/services/authTelemetry.ts';

const MAX_BODY_BYTES = 1024;
const MAX_MS = 600_000;
const ATTEMPT = /^a[0-9a-f]{16}$/;

// Per instance, best effort. Keyed by the page's random id and by one shared bucket, never by IP.
export const ATTEMPT_MAX = 30;
export const TOTAL_MAX = 600;
const perAttempt = createRateLimiter(ATTEMPT_MAX, 60_000);
const total = createRateLimiter(TOTAL_MAX, 60_000);
export const resetRateLimit = () => { perAttempt.reset(); total.reset(); };

const reply = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (!origin || !host) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.origin === origin && url.host === host;
  } catch { return false; }
}

async function boundedText(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, size).toString('utf8');
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

function parseEvent(raw: string) {
  let data: unknown;
  try { data = JSON.parse(raw); }
  catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 4) return null;
  const { attempt, phase, outcome, ms } = data as Record<string, unknown>;
  if (typeof attempt !== 'string' || !ATTEMPT.test(attempt) ||
      !(AUTH_PHASES as readonly unknown[]).includes(phase) ||
      !(AUTH_OUTCOMES as readonly unknown[]).includes(outcome) ||
      typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0 || ms > MAX_MS || ms % 50 !== 0) return null;
  return { attempt, phase, outcome, ms };
}

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') return reply(405);
    if (!sameOrigin(req)) return reply(403);
    let raw: string | null;
    try { raw = await boundedText(req); }
    catch { return reply(400); }
    if (raw === null) return reply(413);
    const event = parseEvent(raw);
    if (!event) return reply(400);
    if (perAttempt.take(event.attempt) || total.take('all')) return reply(429);
    // Production loggers drop `info`; this one event opts in, so every outcome is countable
    // while warn/error (what alerts look at) stay untouched.
    createLogger({ minLevel: 'info', context: { route: 'auth-events' } }).info('auth.phase', event);
    return reply(204);
  },
};
