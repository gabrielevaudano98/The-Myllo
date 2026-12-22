// Customer area endpoint (#57, ADR 0013 §6–§7). Anonymous by design: the only credential is the share
// token, which the page reads from the URL fragment and sends in the `X-Myllo-Share` header, so it never
// appears in a URL, an access log or a Referer. Body, token and IP are never logged (R-41).
// Read-only (legal phase 1): GET returns the quote behind the token and records nothing about the opening.
// Every other method is refused, so answers and openings cannot be recorded even by calling the endpoint
// directly. The database functions mark_opened and respond stay unused until the online acceptance (phase 2).
// Uniform answers: unknown, expired, revoked or trashed → 404 { status: 'not_found' }; a newer revision
// was sent → 410 { status: 'superseded' } with no content.
import { callPublic, clientIp, ipHmac, publicDbConfig, type PublicResult } from './_lib/publicDb.ts';
import { createRateLimiter } from './_lib/limits.ts';
import { errorReason } from './_lib/errorReason.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';

type VercelRequest = { method?: string; headers: Record<string, string | string[] | undefined>; };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

// Per-instance burst guard in front of the persistent limit in the database (public_throttle).
const limiter = createRateLimiter(90, 60_000);
export const resetRateLimit = limiter.reset;

const HTTP_STATUS: Record<string, number> = {
  ok: 200, not_found: 404, superseded: 410, rate_limited: 429,
};

const header = (req: VercelRequest, name: string) => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const log = createLogger({ context: { route: 'public-quote', requestId: newRequestId() } });
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader?.('Referrer-Policy', 'no-referrer');
  const reply = (result: PublicResult | { status: string }) => {
    const code = HTTP_STATUS[result.status] ?? 500;
    if (code === 429) res.setHeader?.('Retry-After', '60');
    res.status(code).json(code === 404 ? { status: 'not_found' } : code === 410 ? { status: 'superseded' } : result);
  };

  if ((req.method ?? 'GET') !== 'GET') {
    res.setHeader?.('Allow', 'GET');
    res.status(405).json({ status: 'method_not_allowed' });
    return;
  }
  const config = publicDbConfig();
  if (!config) {
    res.status(503).json({ status: 'not_configured' });
    return;
  }
  const token = header(req, 'x-myllo-share') ?? '';
  const ip = ipHmac(config.ipSecret, clientIp(req.headers));
  // Malformed tokens are answered like unknown ones, without touching the database.
  if (!TOKEN.test(token)) return reply({ status: 'not_found' });
  if (limiter.take(ip ?? 'no-ip')) return reply({ status: 'rate_limited' });

  try {
    return reply(await callPublic(config, 'get_quote', [token, ip]));
  } catch (error) {
    log.error('public_quote_failed', { error: errorReason(error) });
    res.status(502).json({ status: 'unavailable' });
  }
}
