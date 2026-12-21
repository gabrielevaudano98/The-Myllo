import { createPublicKey, verify } from 'node:crypto';
import { APP_ORIGIN, sealNotice } from './_lib/resetNotice.js';

const MAX_BODY_BYTES = 65536;
const MAX_SIGNATURE_AGE_MS = 300000;
const CACHE_TTL_MS = 600000;
// The notice outlives the link by a short margin, and never Resend's 24 h idempotency window.
const NOTICE_GRACE_MS = 600000;
const NOTICE_MAX_MS = 23 * 3600000;
const UNKNOWN_KEY_REFRESH_MS = 10000;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/u;
const ACTIONS = new Map([
  ['email-verification', 'Conferma la tua email'],
  ['forget-password', 'Scegli una nuova password'],
  ['sign-in', 'Accedi a Myllo'],
]);

let cache;
let pending;

function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid URL');
  return url;
}

function readConfig() {
  const key = process.env.RESEND_AUTH_API_KEY;
  if (!key?.trim() || key === process.env.RESEND_API_KEY) throw new Error('Dedicated auth email key required');
  const auth = httpsUrl(process.env.VITE_NEON_AUTH_URL);
  const jwks = httpsUrl(process.env.VITE_NEON_AUTH_JWKS_URL);
  if (jwks.origin !== auth.origin || auth.search || auth.hash ||
      jwks.search || jwks.hash || jwks.pathname !== auth.pathname.replace(/\/$/, '') + '/.well-known/jwks.json') {
    throw new Error('JWKS must belong to this auth endpoint');
  }
  return { key, auth, jwks };
}

async function keysFor(url, kid) {
  const source = url.href;
  const now = Date.now();
  const same = cache?.source === source;
  const age = same ? now - cache.readAt : Infinity;
  if (same && age < CACHE_TTL_MS &&
      (cache.keys.has(kid) || age < UNKNOWN_KEY_REFRESH_MS)) return cache.keys;
  if (pending?.source === source) return pending.promise;

  const promise = (async () => {
    const response = await fetch(source, { signal: AbortSignal.timeout(2000), redirect: 'error' });
    if (!response.ok) throw new Error('Keys unavailable');
    const jwks = await response.json();
    if (!Array.isArray(jwks?.keys)) throw new Error('Invalid JWKS');
    const keys = new Map();
    for (const key of jwks.keys) {
      if (key?.kty !== 'OKP' || key.crv !== 'Ed25519' || typeof key.kid !== 'string' || !SAFE_ID.test(key.kid) ||
          (key.alg && key.alg !== 'EdDSA') || (key.use && key.use !== 'sig')) continue;
      if (keys.has(key.kid)) throw new Error('Ambiguous JWKS');
      keys.set(key.kid, createPublicKey({ key, format: 'jwk' }));
    }
    if (!keys.size) throw new Error('No signing keys');
    cache = { source, readAt: Date.now(), keys };
    return keys;
  })();
  pending = { source, promise };
  try { return await promise; }
  finally { if (pending?.promise === promise) pending = undefined; }
}

function signedHeaders(req) {
  // Do not mix the legacy and current signature-header sets.
  const current = 'neon-better-auth-';
  const legacy = 'x-neon-';
  const names = ['signature', 'signature-kid', 'timestamp', 'event-id', 'event-type', 'delivery-attempt'];
  const prefix = names.some(name => req.headers.has(current + name)) ? current : legacy;
  const get = name => req.headers.get(prefix + name);
  return { ts: get('timestamp'), kid: get('signature-kid'), jws: get('signature'),
    eventId: get('event-id'), eventType: get('event-type') };
}

function signatureInput(headers, raw) {
  const { ts, kid, jws } = headers;
  if (!/^\d{13}$/.test(ts || '') || Math.abs(Date.now() - Number(ts)) > MAX_SIGNATURE_AGE_MS ||
      !SAFE_ID.test(kid || '') || !jws || jws.length > 2048) return null;
  const parts = jws.split('.');
  if (parts.length !== 3 || parts[1] !== '' || !BASE64URL.test(parts[0]) || !BASE64URL.test(parts[2])) return null;
  const [encoded,, signature] = parts;
  let meta;
  try { meta = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')); }
  catch { return null; }
  if (meta?.alg !== 'EdDSA' || meta.kid !== kid || meta.crit !== undefined || meta.b64 !== undefined) return null;
  const bytes = Buffer.from(signature, 'base64url');
  if (bytes.length !== 64 || bytes.toString('base64url') !== signature) return null;
  const signed = Buffer.from(ts + '.' + raw.toString('base64url')).toString('base64url');
  return { input: Buffer.from(encoded + '.' + signed), bytes };
}

async function boundedBody(req) {
  const declared = req.headers.get('content-length');
  if (declared !== null && Number(declared) > MAX_BODY_BYTES) return null;
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
}

function validateEvent(raw, headers, auth) {
  let payload;
  try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); }
  catch { return null; }
  const { event_type, event_id, user, event_data: data } = payload || {};
  if (!['send.otp', 'send.magic_link'].includes(event_type) ||
      typeof event_id !== 'string' || !SAFE_ID.test(event_id) ||
      (headers.eventId !== null && event_id !== headers.eventId) ||
      (headers.eventType !== null && event_type !== headers.eventType) ||
      typeof user?.email !== 'string' || user.email.length > 254 || /[\x00-\x1f\x7f-\x9f]/.test(user.email) || !EMAIL.test(user.email) ||
      !data || typeof data !== 'object') return null;
  const otp = event_type === 'send.otp';
  const action = ACTIONS.get(otp ? data.otp_type : data.link_type);
  const expiresAt = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : NaN;
  if (!action || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;

  let value = otp ? data.otp_code : data.link_url;
  if (typeof value !== 'string') return null;
  if (otp) {
    if (!/^\d{6}$/.test(value)) return null;
  } else {
    try {
      const link = httpsUrl(value);
      if (link.origin !== auth.origin || !link.pathname.startsWith(auth.pathname.replace(/\/$/, '') + '/')) return null;
      value = link.href;
    } catch { return null; }
  }
  const recovery = !otp && data.link_type === 'forget-password';
  return { eventId: event_id, email: user.email, otp, action, expiresAt, value, recovery };
}

// Adds the sealed "password changed" notice (#7) to the address the recovery link returns to.
// Anything unexpected returns the original link: the reset must never break.
function withNotice(event, auth, key) {
  try {
    const expiresAt = event.expiresAt + NOTICE_GRACE_MS;
    if (expiresAt - Date.now() > NOTICE_MAX_MS) return event.value;
    const link = new URL(event.value);
    const prefix = auth.pathname.replace(/\/$/, '') + '/reset-password/';
    const targets = link.searchParams.getAll('callbackURL');
    if (!link.pathname.startsWith(prefix) || !/^[^/]+$/.test(link.pathname.slice(prefix.length)) || targets.length !== 1) return event.value;
    const target = new URL(targets[0]);
    if (target.origin !== APP_ORIGIN || target.username || target.password || target.searchParams.has('notice')) return event.value;
    target.searchParams.set('notice', sealNotice({ email: event.email, eventId: event.eventId, expiresAt }, key));
    link.searchParams.set('callbackURL', target.href);
    return link.href;
  } catch { return event.value; }
}

const escapeHtml = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function emailContent({ otp, action, expiresAt, value }) {
  const deadline = new Date(expiresAt).toLocaleString('it-IT', {
    timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'long', year: 'numeric',
  });
  const hint = otp ? 'Inserisci questo codice nella finestra di Myllo.' : 'Usa il pulsante per completare la richiesta.';
  const footer = 'Valido fino al ' + deadline + ' (ora italiana). Se non hai richiesto tu questa operazione, ignora il messaggio. Non condividere il codice o il link.';
  const support = 'Se non riesci a completare la richiesta, riapri Myllo e chiedi un nuovo codice o link. Per assistenza contatta il tuo referente Myllo.';
  const button = otp
    ? '<strong style="font-size:30px;letter-spacing:5px">' + value + '</strong>'
    : '<a style="display:inline-block;background:#103f39;color:white;padding:15px 25px;border-radius:8px" href="' + escapeHtml(value) + '">' + action + '</a>';
  return {
    subject: 'Myllo · ' + action,
    text: [action, hint, value, footer, support].join('\n\n'),
    html: '<!doctype html><html lang="it"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div style="max-width:480px;margin:auto;padding:20px;font:16px/1.55 Arial;color:#103f39"><b style="font:bold 26px Georgia">Myllo</b><h1 style="font:30px Georgia">' + action + '</h1><p>' + hint + '</p>' + button + '<p style="font-size:14px;color:#51655f">' + footer + '</p><p style="font-size:14px;color:#51655f">' + support + '</p></div></body></html>',
  };
}

const reply = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export default {
  async fetch(req) {
    if (req.method !== 'POST') return reply(405);
    let raw;
    try { raw = await boundedBody(req); }
    catch { return reply(400); }
    if (raw === null) return reply(413);

    const headers = signedHeaders(req);
    const signature = signatureInput(headers, raw);
    if (!signature) return reply(401);

    let config, keys;
    try {
      config = readConfig();
      keys = await keysFor(config.jwks, headers.kid);
    } catch { return reply(503); }
    const key = keys.get(headers.kid);
    try { if (!key || !verify(null, signature.input, key, signature.bytes)) return reply(401); }
    catch { return reply(401); }

    const event = validateEvent(raw, headers, config.auth);
    if (!event) return reply(400);
    if (event.recovery) event.value = withNotice(event, config.auth, config.key);
    try {
      // Resend's idempotency key is stable across Neon delivery attempts. Click/open
      // tracking is configured at the sending-domain level, not in this API payload;
      // keep it disabled before subscribing this webhook to sensitive link events.
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(2500), redirect: 'error',
        headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json',
          'Idempotency-Key': 'auth/' + event.eventId },
        body: JSON.stringify({ from: 'Myllo <accesso@mail.tyave.com>', to: [event.email], ...emailContent(event) }),
      });
      return reply(response.ok ? 200 : 502);
    } catch { return reply(502); }
  },
};
