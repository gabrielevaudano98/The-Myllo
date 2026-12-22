// Customer area (#57, ADR 0013 §6–§9): api/public-quote.ts and the daily cron against a mocked Neon SQL
// endpoint, the sharing helpers, the page view model, the remote adapter, the unmounted QuoteShareBar
// slot and the deployment wiring (rewrite, headers, cron, function count, precache).
// The database side (grants, expiry, supersede, idempotent accept, no PII) is proven by
// database/tests/0008_client_area.sql. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import handler, { resetRateLimit } from '../api/public-quote.ts';
import cron from '../api/cron/maintenance.ts';
import { ipHmac, clientIp, publicDbConfig } from '../api/_lib/publicDb.ts';
import { CONSENT_VERSION } from '../src/public/consent.ts';
import * as links from '../src/services/shareLinks.ts';
import { buildQuoteView, questionLinks, formatDay } from '../src/public/document.ts';
import { label, publicLang } from '../src/public/i18n.ts';
import { collectPrecache } from '../scripts/build-sw.mjs';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const IP = '203.0.113.7';
const ENV = { PUBLIC_DATABASE_URL: 'postgresql://myllo_public:synthetic@db.example.invalid/myllo', PUBLIC_IP_HMAC_SECRET: 'synthetic-secret-0123456789' }; // secret-scan:ignore (dati sintetici)

/** Calls the handler with a mocked SQL endpoint. `answer(query, params)` returns the function's JSON. */
async function call({ method = 'GET', token = TOKEN, body, env = ENV, answer = () => ({ status: 'ok' }), sqlStatus = 200, asString = false } = {}) {
  const saved = { ...process.env };
  for (const key of ['PUBLIC_DATABASE_URL', 'PUBLIC_IP_HMAC_SECRET']) delete process.env[key];
  Object.assign(process.env, env);
  const sql = [];
  const logs = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://db.example.invalid/sql');
    assert.equal(init.headers['Neon-Connection-String'], ENV.PUBLIC_DATABASE_URL);
    const { query, params } = JSON.parse(init.body);
    sql.push({ query, params });
    if (sqlStatus !== 200) return new Response('{}', { status: sqlStatus });
    const value = answer(query, params);
    return new Response(JSON.stringify({ rows: [{ r: asString ? JSON.stringify(value) : value }] }));
  };
  const original = [console.error, console.warn, console.log];
  console.error = console.warn = console.log = (...args) => logs.push(args.join(' '));
  let status; let response; const headers = {};
  const res = { status(code) { status = code; return this; }, json(value) { response = value; }, setHeader(k, v) { headers[k] = v; } };
  try {
    await handler({ method, headers: { 'x-myllo-share': token, 'x-forwarded-for': `${IP}, 10.0.0.1` }, body }, res);
  } finally {
    globalThis.fetch = previous;
    [console.error, console.warn, console.log] = original;
    process.env = saved;
  }
  return { status, response, headers, sql, logs };
}

test.beforeEach(() => resetRateLimit());

test('public-quote: 503 when not configured, 405 for other methods, malformed token never reaches the database', async () => {
  assert.equal((await call({ env: {} })).status, 503);
  assert.equal((await call({ env: { PUBLIC_DATABASE_URL: ENV.PUBLIC_DATABASE_URL } })).status, 503, 'the IP secret is required too');
  const put = await call({ method: 'PUT' });
  assert.equal(put.status, 405);
  for (const token of ['', 'short', TOKEN + 'x', TOKEN.slice(0, 42) + '!']) {
    const r = await call({ token });
    assert.equal(r.status, 404);
    assert.deepEqual(r.response, { status: 'not_found' });
    assert.equal(r.sql.length, 0);
  }
  assert.equal(publicDbConfig({ PUBLIC_DATABASE_URL: 'https://x', PUBLIC_IP_HMAC_SECRET: ENV.PUBLIC_IP_HMAC_SECRET }), null);
});

test('public-quote GET: fixed query, token and IP HMAC as parameters, no caching, no referrer', async () => {
  const payload = { status: 'ok', company: { name: 'Ditta' }, quote: {}, client: { name: 'Mario' } };
  for (const asString of [false, true]) {
    const r = await call({ answer: () => payload, asString });
    assert.equal(r.status, 200);
    assert.deepEqual(r.response, payload);
    assert.deepEqual(r.sql.map(s => s.query), ['SELECT myllo_public_api.get_quote($1, $2) AS r']);
    assert.equal(r.sql[0].params[0], TOKEN);
    assert.equal(r.sql[0].params[1], ipHmac(ENV.PUBLIC_IP_HMAC_SECRET, IP));
    assert.match(r.sql[0].params[1], /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(r.sql).includes(IP), 'raw IP sent to the database');
    assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.equal(r.headers['Referrer-Policy'], 'no-referrer');
    assert.equal(r.headers['X-Robots-Tag'], 'noindex, nofollow');
  }
});

test('public-quote: uniform answers; superseded and not_found never carry content', async () => {
  const leak = { company: { name: 'Ditta' }, quote: { subject: 'x' } };
  let r = await call({ answer: () => ({ status: 'not_found', ...leak }) });
  assert.equal(r.status, 404); assert.deepEqual(r.response, { status: 'not_found' });
  r = await call({ answer: () => ({ status: 'superseded', ...leak }) });
  assert.equal(r.status, 410); assert.deepEqual(r.response, { status: 'superseded' });
  r = await call({ answer: () => ({ status: 'rate_limited' }) });
  assert.equal(r.status, 429); assert.equal(r.headers['Retry-After'], '60');
  r = await call({ method: 'POST', body: { op: 'respond', kind: 'reject' }, answer: () => ({ status: 'already_decided', kind: 'accept' }) });
  assert.equal(r.status, 409); assert.equal(r.response.kind, 'accept');
});

test('public-quote POST opened: explicit beacon calls mark_opened; GET never does', async () => {
  const get = await call();
  assert.ok(get.sql.every(s => !s.query.includes('mark_opened')));
  const r = await call({ method: 'POST', body: { op: 'opened' }, answer: () => ({ status: 'ok', counted: true }) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.sql.map(s => s.query), ['SELECT myllo_public_api.mark_opened($1, $2) AS r']);
  assert.equal((await call({ method: 'POST', body: { op: 'nope' } })).status, 400);
});

test('public-quote respond: validated before the database, consent version recorded by the server', async () => {
  const invalid = [
    { kind: 'accept', name: 'Mario Rossi', consentVersion: CONSENT_VERSION },
    { kind: 'accept', name: 'Mario Rossi', termsAccepted: true, consentVersion: 'old' },
    { kind: 'accept', termsAccepted: true, consentVersion: CONSENT_VERSION },
    { kind: 'accept', name: 'x'.repeat(121), termsAccepted: true, consentVersion: CONSENT_VERSION },
    { kind: 'accept', name: 'Mario', reason: 'price', termsAccepted: true, consentVersion: CONSENT_VERSION },
    { kind: 'reject', reason: 'boh' },
    { kind: 'question', message: 'x'.repeat(2001) },
    { kind: 'sign' },
    { kind: 'question', message: { html: '<b>' } },
  ];
  for (const body of invalid) {
    const r = await call({ method: 'POST', body: { op: 'respond', ...body } });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.sql.length, 0, JSON.stringify(body));
  }
  const accept = await call({ method: 'POST', body: { op: 'respond', kind: 'accept', name: 'Mario Rossi', termsAccepted: true, consentVersion: CONSENT_VERSION } });
  assert.equal(accept.status, 200);
  assert.equal(accept.sql[0].query, 'SELECT myllo_public_api.respond($1, $2, $3, $4, $5, $6, $7, $8) AS r');
  assert.deepEqual(accept.sql[0].params.slice(0, 7), [TOKEN, 'accept', 'Mario Rossi', null, null, true, CONSENT_VERSION]);
  const reject = await call({ method: 'POST', body: { op: 'respond', kind: 'reject', reason: 'price', message: 'Troppo caro' } });
  assert.deepEqual(reject.sql[0].params.slice(0, 7), [TOKEN, 'reject', null, 'Troppo caro', 'price', false, null]);
});

test('public-quote: database failure is 502 and logs carry no token, IP, name or message', async () => {
  const r = await call({ method: 'POST', sqlStatus: 500, body: { op: 'respond', kind: 'question', name: 'Mario Rossi', message: 'Quando iniziate?' } });
  assert.equal(r.status, 502);
  const logs = r.logs.join('\n');
  for (const secret of [TOKEN, IP, 'Mario Rossi', 'Quando iniziate', ipHmac(ENV.PUBLIC_IP_HMAC_SECRET, IP)]) assert.ok(!logs.includes(secret), secret);
  assert.match(logs, /public_quote_failed/);
});

test('publicDb: client IP from the first forwarded hop; HMAC is keyed and not reversible to the IP', () => {
  assert.equal(clientIp({ 'x-forwarded-for': '198.51.100.2, 10.0.0.1' }), '198.51.100.2');
  assert.equal(clientIp({ 'x-vercel-forwarded-for': '198.51.100.3', 'x-forwarded-for': '1.1.1.1' }), '198.51.100.3');
  assert.equal(clientIp({}), null);
  assert.notEqual(ipHmac('a'.repeat(16), IP), ipHmac('b'.repeat(16), IP));
  assert.notEqual(ipHmac('a'.repeat(16), IP), createHash('sha256').update(IP).digest('hex'));
  assert.equal(ipHmac('a'.repeat(16), null), null);
});

test('cron maintenance: secret required, runs the maintenance function as myllo_maintenance', async () => {
  const run = async (env, headers = {}) => {
    const saved = { ...process.env };
    delete process.env.CRON_SECRET; delete process.env.MAINTENANCE_DATABASE_URL;
    Object.assign(process.env, env);
    const previous = globalThis.fetch; const queries = [];
    globalThis.fetch = async (url, init) => { queries.push(JSON.parse(init.body).query); return new Response(JSON.stringify({ rows: [{ r: { throttle_deleted: 3, ip_cleared: 1 } }] })); };
    const original = console.warn; console.warn = () => {};
    let status; let body;
    try { await cron({ method: 'GET', headers }, { status(c) { status = c; return this; }, json(v) { body = v; }, setHeader() {} }); }
    finally { globalThis.fetch = previous; console.warn = original; process.env = saved; }
    return { status, body, queries };
  };
  const env = { CRON_SECRET: 'cron-synthetic-secret', MAINTENANCE_DATABASE_URL: 'postgresql://m:s@db.example.invalid/myllo' };
  assert.equal((await run({})).status, 503);
  assert.equal((await run(env)).status, 401);
  assert.equal((await run(env, { authorization: 'Bearer wrong' })).status, 401);
  const ok = await run(env, { authorization: 'Bearer cron-synthetic-secret' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.queries, ['SELECT public.myllo_public_maintenance() AS r']);
  assert.deepEqual(ok.body.summary, { throttle_deleted: 3, ip_cleared: 1 });
});

// ---- sharing helpers ----
test('shareLinks: WhatsApp number in international format, Italian prefix by default', () => {
  assert.equal(links.whatsappNumber('+39 333 123 4567'), '393331234567');
  assert.equal(links.whatsappNumber('333 1234567'), '393331234567');
  assert.equal(links.whatsappNumber('011 1234567'), '390111234567');
  assert.equal(links.whatsappNumber('0041 79 123 45 67'), '41791234567');
  assert.equal(links.whatsappNumber('+44 20 7946 0958'), '442079460958');
  for (const bad of ['', null, undefined, '12', 'abc']) assert.equal(links.whatsappNumber(bad), null);
});

test('shareLinks: link in the fragment, prefilled Italian text, WhatsApp first-class and mailto', () => {
  const url = links.shareUrl('https://myllo.tyave.com/', TOKEN);
  assert.equal(url, `https://myllo.tyave.com/c/#${TOKEN}`);
  const input = { companyName: 'Ditta Colori', subject: 'Tinteggiatura soggiorno', quoteRef: '45', url };
  const text = links.shareMessage(input);
  assert.match(text, /^Buongiorno, ecco il preventivo «Tinteggiatura soggiorno» di Ditta Colori\./);
  assert.ok(text.includes(url));
  const wa = links.whatsappShareUrl('333 1234567', input);
  assert.ok(wa.startsWith('https://wa.me/393331234567?text='));
  assert.equal(decodeURIComponent(wa.split('text=')[1]), text);
  assert.ok(links.whatsappShareUrl(null, input).startsWith('https://wa.me/?text='), 'no phone: WhatsApp asks for the contact');
  const mail = links.mailtoUrl('mario@example.com', input);
  assert.ok(mail.startsWith('mailto:mario@example.com?subject='));
  assert.equal(decodeURIComponent(new URL(mail).searchParams.get('subject')), 'Preventivo n. 45 · Ditta Colori');
  assert.ok(links.mailtoUrl('bad address', input).startsWith('mailto:?subject='));
  assert.match(links.shareMessage({ url, quoteRef: '7' }), /^Buongiorno, ecco il preventivo n\. 7\./);
});

test('shareLinks: device token is 32 random bytes; only its SHA-256 goes to the server; creator flag; clipboard', async () => {
  const token = links.generateShareToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(links.generateShareToken(), token);
  assert.equal(await links.shareTokenHash(token), createHash('sha256').update(token).digest('hex'));
  const stored = new Map();
  links.markShareCreatorDevice({ setItem: (k, v) => stored.set(k, v) });
  assert.equal(stored.get('myllo:share-creator'), '1');
  links.markShareCreatorDevice({ setItem: () => { throw new Error('blocked'); } });
  let copied = '';
  assert.equal(await links.copyText('x', { writeText: async t => { copied = t; } }), true);
  assert.equal(copied, 'x');
  assert.equal(await links.copyText('x', { writeText: async () => { throw new Error('denied'); } }), false);
  assert.equal(await links.copyText('x', undefined), false);
});

// ---- page view model: same money domain as the PDF ----
const interiors = {
  status: 'ok', lang: 'it',
  company: { name: 'Ditta Colori', address: 'Via Roma 1', city: 'Torino', vat: '01234567890', phone: '+39 011 111111', email: 'info@ditta.example', disclaimer: 'Pagamento a 30 giorni', footnote: 'Prezzi validi 30 giorni' },
  client: { name: 'Mario Rossi' },
  quote: {
    type: 'INTERNI', date: '01/12/2026', subject: 'Tinteggiatura', discount: 0,
    rooms: [{ id: 'r1', name: 'Soggiorno', surfaceType: 'PARETI', priceMode: 'unified', paintType: 'Idropittura', paintCostPerSqm: 10,
      areaWalls: 40, areaCeiling: 0, totalArea: 40, dimensions: { length: 4, width: 6, height: 2 },
      extras: [{ id: 'p', name: 'Tinteggiatura', kind: 'painting', price: 10, type: 'per_sqm' }, { id: 'e', name: 'Rasatura', price: 150, type: 'fixed', quantity: 1 },
        { id: 'o', name: 'Stucco decorativo', price: 300, type: 'fixed', quantity: 1, optional: true }],
      clientNotes: 'Spostare i mobili', clientNotesReviewed: true }],
    customModules: [{ title: 'Lavori', content: '<p>Protezione pavimenti</p>' }],
    pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 } },
  },
  revision: { no: 2, printedRef: '45', sentAt: '2026-12-01T10:00:00Z', validUntil: '2027-01-15' },
  totals: { subtotal: 55000, discount: 0, net: 55000, vat: 5500, gross: 60500 },
  state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-15T23:00:00Z',
};

test('view model: room rows and totals from the shared domain, optional rows apart, Italian labels', () => {
  const view = buildQuoteView(interiors);
  assert.equal(view.lang, 'it');
  assert.equal(view.ref, '45');
  assert.equal(view.validUntil, '15 gennaio 2027');
  assert.equal(view.clientName, 'Mario Rossi');
  const [room] = view.sections;
  assert.equal(room.title, 'Soggiorno');
  assert.deepEqual(room.rows.map(r => r.name), ['Tinteggiatura', 'Rasatura']);
  assert.match(room.rows[0].amount, /400,00/);
  assert.match(room.rows[0].quantity, /40 mq × 10,00/);
  assert.equal(room.note, 'Spostare i mobili');
  assert.equal(view.optional.length, 1);
  assert.match(view.optional[0].name, /Soggiorno · Stucco decorativo/);
  assert.equal(view.headline.label, 'Totale IVA inclusa');
  assert.match(view.headline.amount, /605,00/);
  assert.deepEqual(view.totals.map(t => t.label), ['Subtotale', 'Imponibile', 'IVA 10%', 'Totale IVA inclusa']);
  assert.match(view.payment[0].label, /Acconto alla conferma \(30%\)/);
  assert.equal(view.conditions, 'Pagamento a 30 giorni\n\nPrezzi validi 30 giorni');
  assert.equal(view.company.lines.join(' | '), 'Via Roma 1 | Torino | P. IVA 01234567890');
  assert.equal(view.modules[0].title, 'Lavori');
});

test('view model: generic quote in English, legacy discount, question links to the company', () => {
  const view = buildQuoteView({
    ...interiors, lang: 'en',
    quote: { type: 'GENERICA', discount: 10, workItems: [{ id: 'w', name: 'Painting', price: 50, billing: 'per_hour', qty: 2 }] },
  });
  assert.equal(view.lang, 'en');
  assert.equal(view.validUntil, '15 January 2027');
  assert.equal(view.sections[0].rows[0].name, 'Painting');
  assert.deepEqual(view.totals.map(t => t.label), ['Subtotal', 'Discount', 'Net total']);
  assert.match(view.headline.amount, /90\.00/);
  const target = questionLinks(view, 'When can you start?');
  assert.ok(target.whatsapp.startsWith('https://wa.me/39011111111?text='));
  assert.match(decodeURIComponent(target.whatsapp), /quote n\. 45.*When can you start\?/);
  assert.equal(target.phone, 'tel:+39011111111');
  assert.ok(target.email.startsWith('mailto:info@ditta.example?subject='));
  assert.equal(publicLang('fr'), 'en');
  assert.equal(publicLang(undefined), 'it');
  assert.equal(formatDay('nope', 'it'), '');
  assert.match(label('it', 'supersededTitle'), /È disponibile una versione aggiornata/);
});

// ---- remote adapter (Neon client stubbed) ----
const shares = await (async () => {
  const built = await build({
    stdin: { contents: "export * from '../src/services/remote/shares.ts';", resolveDir: new URL('.', import.meta.url).pathname, loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub-neon', setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const dataApi = {};', loader: 'js' }));
    } }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
})();

test('remote shares: RPC arguments, token returned once, activity mapped without secrets, error classes', async () => {
  const calls = [];
  const api = shares.createSharesApi({ rpc: async (fn, args) => {
    calls.push([fn, args]);
    if (fn === 'myllo_create_share') return { data: { id: 's1', revision_id: 'r1', quote_id: 'q1', expires_at: '2027-01-15T23:00:00Z', token: TOKEN, replayed: false }, error: null };
    if (fn === 'myllo_revoke_share') return { data: { id: 's1', revoked_at: '2026-12-22T10:00:00Z' }, error: null };
    return { data: { shares: [{ id: 's1', revision_id: 'r1', expires_at: 'e', created_by: 'u', created_at: 'c', first_opened_at: '2026-12-14T17:32:00Z', open_count: 2 }],
      responses: [{ id: 'x', share_id: 's1', revision_id: 'r1', kind: 'accept', signer_name: 'Mario Rossi', consent_version: CONSENT_VERSION, created_at: 'c' }, { id: 'y', kind: 'weird' }] }, error: null };
  } });
  const created = await api.createShare({ revisionId: 'r1' });
  assert.equal(created.token, TOKEN);
  assert.deepEqual(calls[0], ['myllo_create_share', { p_revision_id: 'r1', p_share_id: null, p_token_hash: null, p_expires_at: null }]);
  await api.createShare({ revisionId: 'r1', shareId: 's2', tokenHash: 'a'.repeat(64) });
  assert.equal(calls[1][1].p_token_hash, 'a'.repeat(64));
  assert.equal((await api.revokeShare('s1')).revokedAt, '2026-12-22T10:00:00Z');
  const activity = await api.listActivity('q1');
  assert.deepEqual(activity.shares[0], { id: 's1', quoteId: 'q1', revisionId: 'r1', expiresAt: 'e', createdBy: 'u', createdAt: 'c', firstViewedAt: '2026-12-14T17:32:00Z', viewCount: 2 });
  assert.equal(activity.responses.length, 1);
  assert.equal(activity.responses[0].signerName, 'Mario Rossi');
  const failing = shares.createSharesApi({ rpc: async () => ({ data: null, error: { code: 'MY409', message: 'MYLLO_REVISION_SUPERSEDED' }, status: 409 }) });
  await assert.rejects(failing.createShare({ revisionId: 'r1' }), error => shares.isShareSuperseded(error) && error.status === 409);
  assert.equal(shares.isOfferExpired({ code: 'MY409', message: 'MYLLO_OFFER_EXPIRED' }), true);
  assert.equal(shares.isSharesUnavailable({ code: 'PGRST202' }), true);
});

// ---- slot component (not mounted) ----
const ui = await (async () => {
  const built = await build({
    stdin: { contents: "export { QuoteShareBar } from '../src/components/QuoteShareBar.tsx';", resolveDir: new URL('.', import.meta.url).pathname, loader: 'ts' },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent', jsx: 'automatic', loader: { '.css': 'empty' },
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'lucide-react'],
  });
  mkdirSync(new URL('../node_modules/.cache/', import.meta.url).pathname, { recursive: true });
  const dir = mkdtempSync(join(new URL('../node_modules/.cache/', import.meta.url).pathname, 'share-ui-'));
  const file = join(dir, 'components.mjs');
  writeFileSync(file, built.outputFiles[0].text);
  try {
    const [components, server, react] = await Promise.all([import(file), import('react-dom/server'), import('react')]);
    return { ...components, render: props => server.renderToStaticMarkup(react.createElement(components.QuoteShareBar, props)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();

test('QuoteShareBar: fixed order WhatsApp · Copia link · Email; no copy before the customer area; blocked shows why', () => {
  const base = { online: true, hasClientPhone: true, hasClientEmail: true, onShare: async () => ({ kind: 'cancelled' }), onConfirmSent: () => {} };
  const full = ui.render({ ...base, linkAvailable: true });
  assert.deepEqual([...full.matchAll(/data-channel="(\w+)"/g)].map(m => m[1]), ['whatsapp', 'copy', 'email']);
  assert.match(full, /grid-cols-3/);
  assert.doesNotMatch(full, /myllo-button--primary/, 'no channel is the page primary');
  const before = ui.render({ ...base, linkAvailable: false });
  assert.deepEqual([...before.matchAll(/data-channel="(\w+)"/g)].map(m => m[1]), ['whatsapp', 'email']);
  const blocked = ui.render({ ...base, linkAvailable: true, blocked: { message: 'Manca l’email del cliente', onFix: () => {} } });
  assert.match(blocked, /Manca l’email del cliente/);
  assert.match(blocked, /aria-describedby="quote-share-blocked"/);
  assert.match(blocked, />Correggi</);
  const offline = ui.render({ ...base, linkAvailable: true, online: false, hasClientPhone: false });
  assert.match(offline, /il cliente lo vedrà dopo la sincronizzazione/);
  assert.match(offline, /sceglierai tu il contatto/);
  assert.doesNotMatch(full + offline, /firma/i);
});

// ---- deployment wiring ----
test('deploy: /c rewrites to the customer page with no-referrer headers; one daily cron; within the Hobby function limit', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.rewrites, [{ source: '/c', destination: '/client.html' }, { source: '/c/(.*)', destination: '/client.html' }]);
  for (const source of ['/c', '/c/(.*)', '/client.html']) {
    const headers = Object.fromEntries(config.headers.find(rule => rule.source === source).headers.map(h => [h.key, h.value]));
    assert.equal(headers['Referrer-Policy'], 'no-referrer');
    assert.equal(headers['X-Robots-Tag'], 'noindex, nofollow');
  }
  assert.equal(config.headers.findIndex(r => r.source === '/c') > config.headers.findIndex(r => r.source === '/(.*)'), true, 'overrides the global rule');
  assert.equal(config.crons.length, 1);
  assert.match(config.crons[0].schedule, /^\d+ \d+ \* \* \*$/, 'daily at most (Hobby)');
  const functions = readdirSync(new URL('../api', import.meta.url), { recursive: true }).map(String)
    .filter(file => /\.(ts|js)$/.test(file) && !file.split('/').some(part => part.startsWith('_')));
  assert.ok(functions.length <= 12, `${functions.length} functions: ${functions.join(', ')}`);
  assert.ok(functions.includes('public-quote.ts') && functions.includes('cron/maintenance.ts'));
});

test('client.html: own strict CSP, generic Open Graph, no inline script, never precached', () => {
  const html = readFileSync(new URL('../client.html', import.meta.url), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'inline script');
  assert.ok(!/\son\w+=/i.test(html));
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src 'self'(;|$)/);
  assert.match(html, /<meta name="referrer" content="no-referrer"/);
  assert.match(html, /<meta property="og:title" content="Preventivo da un'impresa su Myllo"/);
  assert.match(html, /noindex/);
  const manifest = {
    'index.html': { file: 'assets/main.js', isEntry: true, imports: ['_shared.js'] },
    'client.html': { file: 'assets/client.js', isEntry: true, imports: ['_shared.js'], css: ['assets/client.css'] },
    '_shared.js': { file: 'assets/shared.js' },
  };
  const urls = collectPrecache(manifest, '<script src="/assets/main.js"></script>');
  assert.ok(!urls.some(url => /client/.test(url)), urls.join(','));
});
