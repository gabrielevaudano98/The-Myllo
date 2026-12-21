// Synthetic security tests for the privileged API boundary (#31): anonymous, expired token,
// foreign account, invalid payload, rate limit, upstream timeout and log hygiene.
// No network, no real data: the data API and providers are stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import sendQuote, { RATE_LIMIT_MAX, resetRateLimit } from '../api/send-quote.ts';
import { resetIdempotencyStore } from '../api/_lib/idempotency.ts';
import { createRateLimiter, fetchWithTimeout } from '../api/_lib/limits.ts';
import { isExpiredToken, rateLimitKey } from '../api/_lib/session.ts';

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const bearer = (sub = 'user-a', exp = Math.floor(Date.now() / 1000) + 600) => `Bearer ${jwt({ sub, exp })}`;
test.beforeEach(() => { resetIdempotencyStore(); resetRateLimit(); });

const body = {
  clientId: 'c-a', quoteId: 'q-a', fileName: 'preventivo.pdf',
  pdfBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  expectedEmail: 'fixture@example.com', expectedQuoteNumber: '42', idempotencyKey: 'send-0123456789abcdef0123',
};

// A tenant-aware stand-in for the data API: RLS means a foreign id simply returns no rows.
async function call({ headers = { authorization: bearer() }, payload = body, ownerOf = { 'c-a': 'user-a' }, dataStatus = 200, method = 'POST' } = {}) {
  const saved = [process.env.VITE_NEON_DATA_API_URL, process.env.RESEND_API_KEY];
  const previous = globalThis.fetch; const logs = [];
  process.env.VITE_NEON_DATA_API_URL = 'https://neon.example.invalid'; process.env.RESEND_API_KEY = 'synthetic-only';
  const seen = { provider: 0, data: 0 };
  globalThis.fetch = async (url, opts) => {
    const value = String(url);
    if (value.startsWith('https://neon.example.invalid/')) {
      seen.data++;
      if (dataStatus !== 200) return new Response('{}', { status: dataStatus });
      const caller = JSON.parse(Buffer.from(String(opts.headers.Authorization).split('.')[1], 'base64url')).sub;
      const id = new URL(value).searchParams.get('id')?.replace('eq.', '');
      if (value.includes('/clients')) return new Response(JSON.stringify(ownerOf[id] === caller ? [{ id, name: 'Cliente', email: 'fixture@example.com' }] : []));
      if (value.includes('/quotes')) return new Response(JSON.stringify([]));
      return new Response(null, { status: 201 });
    }
    if (value === 'https://api.resend.com/emails') { seen.provider++; return new Response('{"id":"msg_synthetic-1"}'); }
    throw new Error('Unexpected request in isolated test');
  };
  const origErr = console.error, origWarn = console.warn, origLog = console.log;
  console.error = console.warn = console.log = (...a) => logs.push(a.join(' '));
  let status, response; const resHeaders = {};
  const res = { status(c) { status = c; return this; }, json(v) { response = v; }, setHeader(k, v) { resHeaders[k] = v; } };
  try { await sendQuote({ method, headers, body: payload }, res); }
  finally {
    globalThis.fetch = previous; console.error = origErr; console.warn = origWarn; console.log = origLog;
    [process.env.VITE_NEON_DATA_API_URL, process.env.RESEND_API_KEY] = saved.map((v) => v);
    if (saved[0] === undefined) delete process.env.VITE_NEON_DATA_API_URL;
    if (saved[1] === undefined) delete process.env.RESEND_API_KEY;
  }
  return { status, response, seen, resHeaders, logs };
}

test('send-quote: anonymous request is refused before any upstream call', async () => {
  for (const headers of [{}, { authorization: '' }, { authorization: 'Bearer ' }, { authorization: 'Basic abc' }]) {
    const r = await call({ headers });
    assert.equal(r.status, 401);
    assert.deepEqual(r.seen, { provider: 0, data: 0 });
  }
});
test('send-quote: expired token is refused locally without touching the data API or provider', async () => {
  const r = await call({ headers: { authorization: bearer('user-a', Math.floor(Date.now() / 1000) - 5) } });
  assert.equal(r.status, 401);
  assert.deepEqual(r.seen, { provider: 0, data: 0 });
});
test('send-quote: token rejected by the data API is refused and nothing is sent', async () => {
  const r = await call({ dataStatus: 401 });
  assert.equal(r.status, 401);
  assert.equal(r.seen.provider, 0);
});
test('send-quote: another account\'s client is invisible (404) and nothing is sent', async () => {
  const r = await call({ headers: { authorization: bearer('user-b') } });
  assert.equal(r.status, 404);
  assert.equal(r.seen.provider, 0);
});
test('send-quote: invalid payload shapes are refused with 4xx and never send', async () => {
  const bad = [undefined, {}, { ...body, clientId: 5 }, { ...body, clientId: '../x' }, { ...body, quoteId: 'a'.repeat(101) },
    { ...body, pdfBase64: 'not-a-pdf' }, { ...body, pdfBase64: 'JVBERi0' + 'A'.repeat(3_600_000) }, { ...body, fileName: 'x'.repeat(201) }, { ...body, expectedEmail: 'a@b,c@d.it' }];
  for (const payload of bad) {
    const r = await call({ payload });
    assert.ok(r.status >= 400 && r.status < 500, `status ${r.status}`);
    assert.equal(r.seen.provider, 0);
  }
});
test('send-quote: per-user rate limit answers 429 with Retry-After; other users are not affected', async () => {
  for (let i = 0; i < RATE_LIMIT_MAX; i++) assert.notEqual((await call({ payload: { ...body, clientId: 'missing' } })).status, 429);
  const limited = await call({ payload: { ...body, clientId: 'missing' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.response.sent, false);
  assert.equal(limited.response.retry, 'safe');
  assert.ok(Number(limited.resHeaders['Retry-After']) >= 1);
  assert.notEqual((await call({ headers: { authorization: bearer('user-c') }, payload: { ...body, clientId: 'missing' } })).status, 429);
});
test('send-quote: an unauthenticated flood cannot consume a legitimate user\'s allowance', async () => {
  for (let i = 0; i < RATE_LIMIT_MAX + 5; i++) await call({ dataStatus: 401 });
  assert.notEqual((await call({ payload: { ...body, clientId: 'missing' } })).status, 429);
});
test('logs never contain tokens, recipients or document content', async () => {
  const token = bearer('user-secret-sub');
  const r = await call({ headers: { authorization: token }, payload: { ...body, clientId: 'missing' } });
  const r2 = await call({ headers: { authorization: token }, dataStatus: 500 });
  const text = [...r.logs, ...r2.logs].join('\n');
  assert.ok(!text.includes(token.slice(7)), 'token in logs');
  assert.ok(!text.includes('fixture@example.com'), 'recipient in logs');
  assert.ok(!text.includes(body.pdfBase64), 'document in logs');
});
test('limits: sliding window limiter and timeouts', async () => {
  const lim = createRateLimiter(2, 1000);
  assert.equal(lim.take('u', 0), 0); assert.equal(lim.take('u', 10), 0);
  assert.ok(lim.take('u', 20) >= 1);
  assert.equal(lim.take('u', 1100), 0);
  const previous = globalThis.fetch;
  globalThis.fetch = (_u, init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)));
  const keepAlive = setTimeout(() => {}, 2000); // AbortSignal.timeout is unref'd
  try { await assert.rejects(fetchWithTimeout('https://x.invalid', {}, 20), (e) => e.name === 'TimeoutError'); }
  finally { globalThis.fetch = previous; clearTimeout(keepAlive); }
});
test('session helpers: expiry and rate-limit key', () => {
  assert.equal(isExpiredToken(bearer('u', 1)), true);
  assert.equal(isExpiredToken(bearer('u')), false);
  assert.equal(isExpiredToken('Bearer opaque-token'), false);
  assert.equal(rateLimitKey(bearer('user-z')), 'user-z');
  assert.equal(rateLimitKey('Bearer opaque-token'), 'session');
});
