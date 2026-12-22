// Customer area endpoint (#57, ADR 0013 §6–§7). Anonymous by design: the only credential is the share
// token, which the page reads from the URL fragment and sends in the `X-Myllo-Share` header, so it never
// appears in a URL, an access log or a Referer. Body, token and IP are never logged (R-41).
//   GET                         → the quote behind the token (does NOT count as "opened")
//   POST { op: 'opened' }       → explicit beacon sent by the page script after rendering
//   POST { op: 'respond', … }   → accept | reject | question
// Uniform answers: unknown, expired, revoked or trashed → 404 { status: 'not_found' }; a newer revision
// was sent → 410 { status: 'superseded' } with no content.
import { callPublic, clientIp, ipHmac, publicDbConfig, type PublicResult } from './_lib/publicDb.ts';
import { createRateLimiter } from './_lib/limits.ts';
import { errorReason } from './_lib/errorReason.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';
import { CONSENT_VERSION } from '../src/public/consent.ts';

type VercelRequest = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const KINDS = ['accept', 'reject', 'question'];
const REASONS = ['price', 'timing', 'competitor', 'postponed', 'other'];
export const MAX_MESSAGE = 2000;

// Per-instance burst guard in front of the persistent limit in the database (public_throttle).
const limiter = createRateLimiter(90, 60_000);
export const resetRateLimit = limiter.reset;

const HTTP_STATUS: Record<string, number> = {
  ok: 200, not_found: 404, superseded: 410, rate_limited: 429, invalid: 400, already_decided: 409,
};

const header = (req: VercelRequest, name: string) => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const optionalText = (value: unknown, max: number): string | null | undefined => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) return undefined;
  return value;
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

  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'POST') {
    res.setHeader?.('Allow', 'GET, POST');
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

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  let op = 'view';
  try {
    if (method === 'GET') return reply(await callPublic(config, 'get_quote', [token, ip]));
    op = typeof body.op === 'string' ? body.op : '';
    if (op === 'opened') return reply(await callPublic(config, 'mark_opened', [token, ip]));
    if (op !== 'respond') return reply({ status: 'invalid' });

    const kind = body.kind;
    const name = optionalText(body.name, 120);
    const message = optionalText(body.message, MAX_MESSAGE);
    const reason = body.reason === undefined || body.reason === null || body.reason === '' ? null : body.reason;
    if (typeof kind !== 'string' || !KINDS.includes(kind) || name === undefined || message === undefined
        || (reason !== null && (typeof reason !== 'string' || !REASONS.includes(reason) || kind !== 'reject'))) {
      return reply({ status: 'invalid' });
    }
    const accepting = kind === 'accept';
    // The consent text is versioned: an acceptance records exactly which wording the customer saw.
    if (accepting && (body.termsAccepted !== true || body.consentVersion !== CONSENT_VERSION || !name)) return reply({ status: 'invalid' });
    const result = await callPublic(config, 'respond', [
      token, kind, name, message, reason, accepting, accepting ? CONSENT_VERSION : null, ip,
    ]);
    log.warn('client_response', { kind, outcome: result.status });
    return reply(result);
  } catch (error) {
    log.error('public_quote_failed', { op, error: errorReason(error) });
    res.status(502).json({ status: 'unavailable' });
  }
}
