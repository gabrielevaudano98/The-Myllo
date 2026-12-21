import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import handler from '../api/auth-notice.js';
import { openNotice, sealNotice } from '../api/_lib/resetNotice.js';
import { notifyPasswordChanged, readResetNotice } from '../src/services/authNotice.ts';

const KEY = 'synthetic-auth-only';
const ORIGIN = 'https://myllo.tyave.com';
const EMAIL = 'account@example.invalid';
const seal = (overrides = {}, key = KEY) =>
  sealNotice({ email: EMAIL, eventId: 'fixture-event', expiresAt: Date.now() + 600000, ...overrides }, key);
const post = (body, headers = { origin: ORIGIN }) => new Request(ORIGIN + '/api/auth-notice', {
  method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body),
});

async function simulate(run, { env = {}, status = 200, throws = false } = {}) {
  const originalFetch = globalThis.fetch;
  const values = { RESEND_AUTH_API_KEY: KEY, RESEND_API_KEY: 'synthetic-quote-only', ...env };
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const calls = [];
  const logged = [];
  const consoles = ['log', 'warn', 'error', 'info'].map(name => [name, console[name]]);
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    for (const [name] of consoles) console[name] = (...args) => logged.push(args);
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts });
      if (throws) throw new Error('synthetic network error');
      return Response.json({}, { status });
    };
    await run(calls);
    assert.deepEqual(logged, [], 'nothing is logged');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, method] of consoles) console[name] = method;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
const answer = async (response, status) => {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(await response.text(), '');
};

test('seal: opaque, round trips; tampering, another key and expiry are refused', () => {
  const notice = seal();
  assert.match(notice, /^[A-Za-z0-9_-]+$/);
  assert.ok(!Buffer.from(notice, 'base64url').includes(EMAIL));
  assert.equal(openNotice(notice, KEY).email, EMAIL);
  for (const index of [0, 20, notice.length - 2]) {
    const changed = notice.slice(0, index) + (notice[index] === 'A' ? 'B' : 'A') + notice.slice(index + 1);
    assert.equal(openNotice(changed, KEY), null);
  }
  assert.equal(openNotice(notice.slice(0, -8), KEY), null);
  assert.equal(openNotice(notice, 'another-key'), null);
  assert.equal(openNotice(seal({ expiresAt: Date.now() - 1 }), KEY), null);
  assert.notEqual(seal({ eventId: 'other' }).slice(0, 16), notice.slice(0, 16), 'different content, different IV');
});

test('notice: sends the Italian email to the sealed recipient; replay reuses key and body', async () => {
  await simulate(async calls => {
    const notice = seal();
    await answer(await handler.fetch(post({ notice, email: 'attacker@example.invalid' })), 204);
    await answer(await handler.fetch(post({ notice })), 204);
    const [first, second] = calls;
    assert.equal(first.url, 'https://api.resend.com/emails');
    assert.equal(first.opts.headers.Authorization, 'Bearer ' + KEY);
    assert.equal(first.opts.headers['Idempotency-Key'], 'auth-notice/fixture-event');
    assert.equal(second.opts.headers['Idempotency-Key'], 'auth-notice/fixture-event');
    assert.equal(first.opts.body, second.opts.body);
    assert.equal(first.opts.redirect, 'error');
    assert.ok(first.opts.signal);
    const body = JSON.parse(first.opts.body);
    assert.deepEqual(body.to, [EMAIL]);
    assert.equal(body.subject, 'La password di Myllo è stata modificata');
    assert.match(body.text, /Se non sei stato tu/);
    assert.doesNotMatch(body.text + body.html, /https?:|href|account@/);
  });
});

test('notice: method, origin, size, body and seal are all checked before sending', async () => {
  await simulate(async calls => {
    const notice = seal();
    await answer(await handler.fetch(new Request(ORIGIN + '/api/auth-notice')), 405);
    for (const headers of [{}, { origin: 'https://evil.invalid' }, { origin: ORIGIN + '.evil.invalid' }, { origin: 'null' }]) {
      await answer(await handler.fetch(post({ notice }, headers)), 403);
    }
    await answer(await handler.fetch(post('x'.repeat(4097))), 413);
    for (const body of ['not json', 'null', {}, { notice: 7 }, { notice: notice.slice(0, -4) },
      { notice: seal({ expiresAt: Date.now() - 1 }) }, { notice: seal({}, 'another-key') }]) {
      await answer(await handler.fetch(post(body)), 400);
    }
    assert.equal(calls.length, 0);
  });
});

test('notice: missing or shared key fails closed; provider failures are uniform', async () => {
  for (const RESEND_AUTH_API_KEY of [undefined, 'synthetic-quote-only']) {
    await simulate(async calls => {
      await answer(await handler.fetch(post({ notice: seal() })), 503);
      assert.equal(calls.length, 0);
    }, { env: { RESEND_AUTH_API_KEY } });
  }
  for (const options of [{ status: 500 }, { throws: true }]) {
    await simulate(async () => answer(await handler.fetch(post({ notice: seal() })), 502), options);
  }
});

test('client: reads only a well formed notice and never throws', async () => {
  const notice = seal();
  assert.equal(readResetNotice('?auth=reset&notice=' + notice + '&token=t'), notice);
  for (const search of ['', '?auth=reset', '?notice=short', '?notice=' + 'a'.repeat(50) + '%3C']) assert.equal(readResetNotice(search), null);
  await simulate(async calls => {
    await notifyPasswordChanged(null);
    assert.equal(calls.length, 0);
    await notifyPasswordChanged(notice);
    assert.equal(calls[0].url, '/api/auth-notice');
    assert.equal(calls[0].opts.keepalive, true);
    assert.deepEqual(JSON.parse(calls[0].opts.body), { notice });
  });
  await simulate(async () => notifyPasswordChanged(notice), { throws: true });
});

// A .js function is not compiled by Vercel: a ".ts" import in it would crash at startup.
test('JavaScript api functions never import .ts modules', () => {
  const dir = new URL('../api/', import.meta.url);
  for (const file of readdirSync(dir, { recursive: true }).map(String).filter(name => name.endsWith('.js'))) {
    for (const [, spec] of readFileSync(new URL(file, dir), 'utf8').matchAll(/(?:^import|\bfrom)\s*['"]([^'"]+)['"]/gm)) {
      assert.doesNotMatch(spec, /\.ts$/, `${file}: ${spec}`);
    }
  }
});
