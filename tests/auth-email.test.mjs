import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { openNotice } from '../api/_lib/resetNotice.js';

const AUTH = 'https://auth.example.invalid/fixture/auth';
const JWKS = AUTH + '/.well-known/jwks.json';
const RESEND = 'https://api.resend.com/emails';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture-key', alg: 'EdDSA', use: 'sig' };
let handlerVersion = 0;

function event(overrides = {}) {
  return {
    event_id: '00000000-0000-4000-8000-000000000001',
    event_type: 'send.otp',
    user: { email: 'account@example.invalid' },
    event_data: { otp_type: 'email-verification', otp_code: '123456', expires_at: new Date(Date.now() + 300000).toISOString() },
    ...overrides,
  };
}

function request(payload, options = {}) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const ts = String(options.ts ?? Date.now());
  const encoded = Buffer.from(JSON.stringify({ alg: 'EdDSA', kid: jwk.kid, ...options.meta })).toString('base64url');
  const bound = Buffer.from(ts + '.' + Buffer.from(raw).toString('base64url')).toString('base64url');
  const signature = sign(null, Buffer.from(encoded + '.' + bound), privateKey).toString('base64url');
  const prefix = options.legacy ? 'x-neon-' : 'neon-better-auth-';
  const headers = new Headers({
    [prefix + 'signature']: encoded + '..' + signature,
    [prefix + 'signature-kid']: jwk.kid,
    [prefix + 'timestamp']: ts,
    [prefix + 'event-id']: payload?.event_id || 'unused',
    [prefix + 'event-type']: payload?.event_type || 'unused',
    [prefix + 'delivery-attempt']: '1',
    'content-type': 'application/json',
  });
  options.modifyHeaders?.(headers);
  return new Request('https://myllo.example.invalid/api/auth-email', { method: 'POST', headers,
    body: options.tamper ? raw + ' ' : raw });
}

async function simulate(run, options = {}) {
  const originalFetch = globalThis.fetch;
  const env = {
    RESEND_AUTH_API_KEY: 'synthetic-auth-only',
    RESEND_API_KEY: 'synthetic-quote-only',
    VITE_NEON_AUTH_URL: AUTH,
    VITE_NEON_AUTH_JWKS_URL: JWKS,
    ...options.env,
  };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const calls = [];
  let readCount = 0;
  try {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    globalThis.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts });
      if (String(url) === JWKS) {
        readCount++;
        if (options.keysFail && (options.keysFail === true || readCount === 1)) return new Response(null, { status: 503 });
        return Response.json({ keys: options.jwks || [jwk] });
      }
      if (String(url) === RESEND) {
        if (options.resendThrows) throw new Error('synthetic network error');
        return Response.json({}, { status: options.resendStatus || 200 });
      }
      throw new Error('Unexpected request in synthetic test');
    };
    // Each simulation uses a fresh module so cached public keys cannot mask a fixture.
    const handler = (await import('../api/auth-email.js?fixture=' + ++handlerVersion)).default;
    await run(handler, calls);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const sends = calls => calls.filter(({ url }) => url === RESEND);

test('auth email: signed OTP uses dedicated key, Italian text and HTML; no quote key or arbitrary recipient', async () => {
  await simulate(async (handler, calls) => {
    const response = await handler.fetch(request(event()));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(await response.text(), '');
    assert.equal(sends(calls).length, 1);
    const { opts } = sends(calls)[0];
    assert.equal(opts.headers.Authorization, 'Bearer synthetic-auth-only');
    assert.equal(opts.headers['Idempotency-Key'], 'auth/' + event().event_id);
    assert.equal(opts.redirect, 'error');
    const body = JSON.parse(opts.body);
    assert.equal(body.from, 'Myllo <accesso@mail.tyave.com>');
    assert.deepEqual(body.to, ['account@example.invalid']);
    assert.match(body.subject, /Conferma la tua email/);
    for (const content of [body.text, body.html]) {
      assert.match(content, /123456/);
      assert.match(content, /Valido fino al/);
      assert.match(content, /ignora il messaggio/);
      assert.match(content, /assistenza/);
    }
    assert.match(body.html, /lang="it"/);
    assert.doesNotMatch(body.html, /<img|<script/);
  });
});

test('auth email: all supported purpose and delivery combinations; recovery/link remains direct and escaped', async () => {
  await simulate(async (handler, calls) => {
    const purposes = [
      ['email-verification', 'Conferma la tua email'],
      ['forget-password', 'Scegli una nuova password'],
      ['sign-in', 'Accedi a Myllo'],
    ];
    let n = 0;
    for (const [purpose, title] of purposes) {
      for (const otp of [true, false]) {
        const payload = event({
          event_id: 'fixture-' + ++n,
          event_type: otp ? 'send.otp' : 'send.magic_link',
          event_data: {
            expires_at: new Date(Date.now() + 300000).toISOString(),
            ...(otp ? { otp_type: purpose, otp_code: '123456' } : {
              link_type: purpose, link_url: AUTH + '/verify?fixture=1&next=2',
            }),
          },
        });
        assert.equal((await handler.fetch(request(payload, { legacy: n === 1 }))).status, 200);
        const body = JSON.parse(sends(calls).at(-1).opts.body);
        assert.equal(body.subject, 'Myllo · ' + title);
        if (!otp) {
          assert.ok(body.text.includes(payload.event_data.link_url));
          assert.ok(body.html.includes('href="' + payload.event_data.link_url.replaceAll('&', '&amp;') + '"'));
        }
      }
    }
    assert.equal(sends(calls).length, 6);
    assert.equal(calls.filter(({ url }) => url === JWKS).length, 1);
  });
});

test('auth email: missing or reused auth key and invalid signing-key configuration fail closed', async () => {
  for (const env of [
    { RESEND_AUTH_API_KEY: undefined },
    { RESEND_AUTH_API_KEY: 'synthetic-quote-only' },
    { VITE_NEON_AUTH_JWKS_URL: undefined },
    { VITE_NEON_AUTH_JWKS_URL: 'https://different.example.invalid/.well-known/jwks.json' },
    { VITE_NEON_AUTH_JWKS_URL: 'https://auth.example.invalid/another/auth/.well-known/jwks.json' },
  ]) {
    await simulate(async (handler, calls) => {
      assert.equal((await handler.fetch(request(event()))).status, 503);
      assert.equal(calls.length, 0);
    }, { env });
  }
});

test('auth email: method, missing signature, expired timestamp, wrong timestamp, malformed JWS and mixed header sets rejected', async () => {
  await simulate(async (handler, calls) => {
    assert.equal((await handler.fetch(new Request('https://myllo.example.invalid/api/auth-email'))).status, 405);
    assert.equal((await handler.fetch(new Request('https://myllo.example.invalid/api/auth-email', { method: 'POST', body: '{}' }))).status, 401);
    for (const options of [
      { ts: Date.now() - 301000 },
      { ts: Date.now() + 301000 },
      { meta: { alg: 'none' } },
      { meta: { kid: 'different-key' } },
      { meta: { crit: ['b64'], b64: false } },
      { modifyHeaders: h => h.set('neon-better-auth-signature', 'junk..junk') },
      { modifyHeaders: h => { h.set('x-neon-signature-kid', h.get('neon-better-auth-signature-kid')); h.delete('neon-better-auth-signature-kid'); } },
      { tamper: true },
    ]) {
      assert.equal((await handler.fetch(request(event(), options))).status, 401);
    }
    assert.equal(sends(calls).length, 0);
  });
});

test('auth email: signed invalid payloads or untrusted links never reach email provider', async () => {
  await simulate(async (handler, calls) => {
    const validData = event().event_data;
    const malformed = [
      'not JSON', null,
      event({ event_id: 'unsafe/id' }),
      event({ event_type: 'unknown' }),
      event({ user: { email: 'one@example.invalid,two@example.invalid' } }),
      event({ user: {} }),
      event({ event_data: null }),
      event({ event_data: { ...validData, otp_type: 'constructor' } }),
      event({ event_data: { ...validData, otp_code: 123456 } }),
      event({ event_data: { ...validData, otp_code: '<img>' } }),
      event({ event_data: { ...validData, expires_at: 'yesterday' } }),
      event({ event_data: { ...validData, expires_at: new Date(Date.now() - 1000).toISOString() } }),
      ...['http://auth.example.invalid/verify', 'https://auth.example.invalid.evil.invalid/verify', 'https://user:pass@auth.example.invalid/verify', 'https://auth.example.invalid/another/auth/verify', 'javascript:alert(1)'].map(link_url =>
        event({ event_type: 'send.magic_link', event_data: { link_type: 'sign-in', link_url, expires_at: validData.expires_at } })),
    ];
    for (const payload of malformed) {
      assert.equal((await handler.fetch(request(payload))).status, 400);
    }
    assert.equal((await handler.fetch(request(event(), { modifyHeaders: h => h.set('neon-better-auth-event-id', 'different-event') }))).status, 400);
    assert.equal(sends(calls).length, 0);
  });
});

test('auth email: bounded raw body rejected before key lookup', async () => {
  await simulate(async (handler, calls) => {
    assert.equal((await handler.fetch(request('x'.repeat(65537)))).status, 413);
    assert.equal(calls.length, 0);
  });
});

test('auth email: transient JWKS failure is retryable, and a later valid attempt reloads keys', async () => {
  await simulate(async (handler, calls) => {
    assert.equal((await handler.fetch(request(event()))).status, 503);
    assert.equal((await handler.fetch(request(event()))).status, 200);
    assert.equal(sends(calls).length, 1);
    assert.equal(calls.filter(({ url }) => url === JWKS).length, 2);
  }, { keysFail: 'first-attempt' });
});

test('auth email: wrong public key rejects a cryptographically invalid signature', async () => {
  const wrongKey = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' });
  await simulate(async (handler, calls) => {
    assert.equal((await handler.fetch(request(event()))).status, 401);
    assert.equal(sends(calls).length, 0);
  }, { jwks: [{ ...jwk, ...wrongKey }] });
});

test('auth email: provider errors do not claim delivery; retry keeps exact same provider idempotency key and payload', async () => {
  await simulate(async (handler, calls) => {
    const payload = event();
    assert.equal((await handler.fetch(request(payload))).status, 502);
    assert.equal((await handler.fetch(request(payload, { modifyHeaders: h => h.set('neon-better-auth-delivery-attempt', '2') }))).status, 502);
    const [first, second] = sends(calls);
    assert.equal(first.opts.headers['Idempotency-Key'], second.opts.headers['Idempotency-Key']);
    assert.equal(first.opts.body, second.opts.body);
  }, { resendStatus: 429 });
  await simulate(async (handler, calls) => {
    assert.equal((await handler.fetch(request(event()))).status, 502);
    assert.equal(sends(calls).length, 1);
  }, { resendThrows: true });
});

const APP = 'https://myllo.tyave.com/?auth=reset';
const resetLink = (callbackURL = APP, path = '/reset-password/synthetic-reset-token') =>
  AUTH + path + '?callbackURL=' + encodeURIComponent(callbackURL);
const linkEvent = (link_url, extra = {}) => event({ event_type: 'send.magic_link',
  event_data: { link_type: 'forget-password', link_url, expires_at: new Date(Date.now() + 300000).toISOString(), ...extra } });
const sentLink = call => JSON.parse(call.opts.body).text.split('\n\n')[2];

test('auth email: recovery link gains a sealed notice, stable across redeliveries', async () => {
  await simulate(async (handler, calls) => {
    const payload = linkEvent(resetLink());
    assert.equal((await handler.fetch(request(payload))).status, 200);
    assert.equal((await handler.fetch(request(payload))).status, 200);
    const [first, second] = sends(calls);
    assert.equal(first.opts.body, second.opts.body, 'same Idempotency-Key needs the same body');
    const link = new URL(sentLink(first));
    assert.equal(link.pathname, new URL(AUTH).pathname + '/reset-password/synthetic-reset-token');
    const callback = new URL(link.searchParams.get('callbackURL'));
    assert.equal(callback.origin, 'https://myllo.tyave.com');
    assert.equal(callback.searchParams.get('auth'), 'reset');
    const notice = callback.searchParams.get('notice');
    assert.ok(!notice.includes('account'));
    assert.deepEqual(openNotice(notice, 'synthetic-auth-only'), {
      email: 'account@example.invalid', eventId: payload.event_id,
      expiresAt: Date.parse(payload.event_data.expires_at) + 600000,
    });
  });
});

test('auth email: any unexpected recovery link is sent unchanged', async () => {
  await simulate(async (handler, calls) => {
    const unchanged = [
      linkEvent(resetLink('https://myllo.tyave.com.evil.invalid/?auth=reset')),
      linkEvent(resetLink('http://myllo.tyave.com/?auth=reset')),
      linkEvent(resetLink('https://myllo.tyave.com:444/?auth=reset')),
      linkEvent(resetLink('/?auth=reset')),
      linkEvent(resetLink(APP + '&notice=existing')),
      linkEvent(resetLink() + '&callbackURL=' + encodeURIComponent(APP)),
      linkEvent(resetLink(APP, '/verify')),
      linkEvent(resetLink(APP, '/reset-password/a/b')),
      linkEvent(AUTH + '/reset-password/synthetic-reset-token'),
      linkEvent(resetLink(), { link_type: 'sign-in' }),
      linkEvent(resetLink(), { expires_at: new Date(Date.now() + 25 * 3600000).toISOString() }),
    ];
    for (const payload of unchanged) {
      assert.equal((await handler.fetch(request(payload))).status, 200);
      assert.equal(sentLink(sends(calls).at(-1)), new URL(payload.event_data.link_url).href);
    }
  });
});
