import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import handler, { RATE_LIMIT_MAX, resetRateLimit } from '../api/translate.ts';

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const validToken = (sub = 'user-1', exp = Math.floor(Date.now() / 1000) + 600) => `Bearer ${jwt({ sub, exp })}`;
beforeEach(() => resetRateLimit());

async function call({ headers = { authorization: validToken() }, body = { html: '<p>Ciao</p>', targetLang: 'en' }, session = true, method = 'POST' } = {}) {
  const previous = globalThis.fetch;
  const env = ['VITE_NEON_DATA_API_URL', 'GEMINI_API_KEY'].map((k) => [k, process.env[k]]);
  process.env.VITE_NEON_DATA_API_URL = 'https://neon.example.invalid';
  process.env.GEMINI_API_KEY = 'synthetic-only';
  const providerCalls = [];
  globalThis.fetch = async (url) => {
    const value = String(url);
    if (value.startsWith('https://neon.example.invalid/')) return new Response('[]', { status: session ? 200 : 401 });
    if (value.startsWith('https://generativelanguage.googleapis.com/')) {
      providerCalls.push(value);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '<p>Hello</p>' }] } }] }));
    }
    throw new Error('Unexpected request in isolated test');
  };
  let status, response; const resHeaders = {};
  const res = { status(c) { status = c; return this; }, json(v) { response = v; }, setHeader(k, v) { resHeaders[k] = v; } };
  try { await handler({ method, headers, body }, res); }
  finally {
    globalThis.fetch = previous;
    for (const [k, v] of env) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  return { status, response, resHeaders, providerCalls };
}

test('anonymous request is refused with 401 and never reaches the provider', async () => {
  const r = await call({ headers: {} });
  assert.equal(r.status, 401);
  assert.equal(r.providerCalls.length, 0);
});
test('rejected or expired session gets 401', async () => {
  assert.equal((await call({ session: false })).status, 401);
  const expired = validToken('user-1', Math.floor(Date.now() / 1000) - 10);
  assert.equal((await call({ headers: { authorization: expired } })).status, 401);
});
test('oversized text gets 413', async () => {
  const r = await call({ body: { html: 'a'.repeat(40_001), targetLang: 'en' } });
  assert.equal(r.status, 413);
  assert.equal(r.providerCalls.length, 0);
});
test('invalid payload gets 400', async () => {
  for (const body of [{ html: 5, targetLang: 'en' }, { html: '<p>x</p>', targetLang: 'xx' }, { html: '<p>x</p>' }, 'text', []]) {
    assert.equal((await call({ body })).status, 400);
  }
});
test('best-effort per-user rate limit returns 429 with Retry-After', async () => {
  for (let i = 0; i < RATE_LIMIT_MAX; i++) assert.equal((await call()).status, 200);
  const limited = await call();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.resHeaders['Retry-After']) >= 1);
  assert.equal((await call({ headers: { authorization: validToken('user-2') } })).status, 200);
});
test('authenticated valid request returns translated html from the mocked provider', async () => {
  const r = await call();
  assert.equal(r.status, 200);
  assert.deepEqual(r.response, { translatedHtml: '<p>Hello</p>' });
  assert.equal(r.providerCalls.length, 1);
});
