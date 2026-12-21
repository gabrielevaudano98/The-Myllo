import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import handler, { ATTEMPT_MAX, TOTAL_MAX, resetRateLimit } from '../api/auth-events.ts';
import { AUTH_OUTCOMES, AUTH_PHASES, outcomeOf, startAuthPhase } from '../src/services/authTelemetry.ts';

const HOST = 'myllo.tyave.com';
const valid = { attempt: 'a0123456789012345', phase: 'login', outcome: 'ok', ms: 850 };
const post = (body, headers = {}) => new Request('https://' + HOST + '/api/auth-events', {
  method: 'POST', headers: { origin: 'https://' + HOST, host: HOST, ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

async function captured(run) {
  resetRateLimit();
  const lines = [];
  const consoles = ['log', 'warn', 'error'].map(name => [name, console[name]]);
  const env = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'production';
  for (const [name] of consoles) console[name] = line => lines.push({ stream: name, line });
  try { await run(lines); }
  finally {
    for (const [name, method] of consoles) console[name] = method;
    if (env === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = env;
  }
}

test('events: every outcome is logged in production as one unredacted info line', async () => {
  await captured(async lines => {
    for (const phase of AUTH_PHASES) for (const outcome of AUTH_OUTCOMES.slice(0, 3)) {
      const response = await handler.fetch(post({ ...valid, phase, outcome }, {
        'x-forwarded-for': '203.0.113.9', 'user-agent': 'synthetic-agent', cookie: 'synthetic=1' }));
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.equal(lines.at(-1).stream, 'log');
      assert.deepEqual(JSON.parse(lines.at(-1).line),
        { level: 'info', event: 'auth.phase', route: 'auth-events', ...valid, phase, outcome });
    }
  });
  await captured(async lines => {
    for (const outcome of AUTH_OUTCOMES) await handler.fetch(post({ ...valid, outcome }));
    assert.deepEqual(lines.map(l => JSON.parse(l.line).outcome), [...AUTH_OUTCOMES]);
  });
});

test('events: strict allowlist, same origin and size; nothing rejected reaches the log', async () => {
  await captured(async lines => {
    assert.equal((await handler.fetch(new Request('https://' + HOST + '/api/auth-events'))).status, 405);
    for (const headers of [{ origin: 'https://evil.invalid' }, { origin: 'http://' + HOST }, { origin: 'null' }, { origin: '' }]) {
      assert.equal((await handler.fetch(post(valid, headers))).status, 403);
    }
    assert.equal((await handler.fetch(post('x'.repeat(1025)))).status, 413);
    const { ms, ...missing } = valid;
    for (const body of ['not json', 'null', '[]', missing, { ...valid, email: 'account@example.invalid' },
      { ...valid, phase: 'account@example.invalid' }, { ...valid, outcome: 'other' }, { ...valid, attempt: 'user-1' },
      { ...valid, ms: 851 }, { ...valid, ms: -50 }, { ...valid, ms: '850' }, { ...valid, ms: ms * 1000 }]) {
      assert.equal((await handler.fetch(post(body))).status, 400);
    }
    assert.deepEqual(lines, []);
  });
});

test('events: per page and total rate limits', async () => {
  await captured(async lines => {
    for (let i = 0; i < ATTEMPT_MAX; i++) assert.equal((await handler.fetch(post(valid))).status, 204);
    assert.equal((await handler.fetch(post(valid))).status, 429);
    assert.equal(lines.length, ATTEMPT_MAX);
  });
  await captured(async () => {
    const id = n => 'a' + n.toString(16).padStart(16, '0');
    for (let i = 0; i < TOTAL_MAX; i++) await handler.fetch(post({ ...valid, attempt: id(i) }));
    assert.equal((await handler.fetch(post({ ...valid, attempt: id(TOTAL_MAX) }))).status, 429);
  });
});

test('client: outcome mapping covers Better Auth errors', () => {
  assert.equal(outcomeOf(null), 'ok');
  assert.equal(outcomeOf(undefined), 'ok');
  for (const [error, outcome] of [
    [{ code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 }, 'invalid_credentials'], [{ code: 'EMAIL_NOT_VERIFIED', status: 403 }, 'not_verified'],
    [{ code: 'invalid_otp' }, 'invalid_code'], [{ code: 'OTP_EXPIRED' }, 'expired'], [{ code: 'INVALID_TOKEN' }, 'expired'],
    [{ status: 429 }, 'rate_limited'], [{ code: 'INVALID_ORIGIN', status: 403 }, 'origin'], [{ status: 504 }, 'timeout'],
    [{ status: 500 }, 'provider_error'], [{ code: 'constructor', status: 400 }, 'provider_error'],
    [{ code: 20 }, 'network'], [{}, 'network'], [{ code: 'access_denied' }, 'cancelled'],
  ]) assert.equal(outcomeOf(error), outcome, JSON.stringify(error));
});

test('client: silent outside a production bundle', () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => assert.fail('no request expected');
  try { startAuthPhase('login')('ok'); }
  finally { globalThis.fetch = original; }
});

test('client: production bundle sends once, anonymously, honours opt-out and never throws', async () => {
  const compiled = await build({
    entryPoints: [fileURLToPath(new URL('../src/services/authTelemetry.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', define: { 'import.meta.env': '{"PROD":true}' },
  });
  const client = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const sent = [];
  const use = navigator => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator });
  const beacon = (url, body) => { sent.push([url, JSON.parse(body)]); return true; };
  try {
    use({ sendBeacon: beacon });
    const end = client.startAuthPhase('login');
    end('ok'); end('network');
    client.startAuthPhase('reset')('expired');
    client.startAuthPhase('unknown')('ok');
    client.startAuthPhase('login')('account@example.invalid');
    assert.equal(sent.length, 2);
    const [url, body] = sent[0];
    assert.equal(url, '/api/auth-events');
    assert.deepEqual(Object.keys(body), ['attempt', 'phase', 'outcome', 'ms']);
    assert.match(body.attempt, /^a[0-9a-f]{16}$/);
    assert.equal(body.ms % 50, 0);
    assert.equal(sent[1][1].attempt, body.attempt);
    await captured(async () => assert.equal((await handler.fetch(post(body))).status, 204));
    for (const optOut of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
      use({ sendBeacon: beacon, ...optOut });
      client.startAuthPhase('login')('ok');
    }
    assert.equal(sent.length, 2);
    use({ sendBeacon: () => { throw new Error('synthetic'); } });
    assert.doesNotThrow(() => client.startAuthPhase('login')('ok'));
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});
