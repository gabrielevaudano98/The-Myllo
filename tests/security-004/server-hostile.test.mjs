// P4-A (docs/SECURITY-REVIEW-004.md): hostile tests on the server routes and shared helpers of 0.0.4.
// shareUrl allow-list (no open redirect / arbitrary links from Myllo's domain), email header injection,
// uniform 404 for share tokens, no PII/token/IP in logs (console spied), forged attachment keys, MIME and
// size limits, CSV formula injection, service worker scope, IndexedDB scope per (account, company).
// Everything external is mocked; synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import publicQuote, { resetRateLimit as resetPublic } from '../../api/public-quote.ts';
import attachments, { resetRateLimit as resetAttachments } from '../../api/attachments.ts';
import { getShareUrlForRevision } from '../../api/_lib/shareLink.ts';
import { senderHeader, replyToAddress, renderQuoteEmail } from '../../api/_lib/emailTemplates.ts';
import { presignGet, presignPut, headObject, deleteObject } from '../../api/_lib/storage.ts';
import { toCsv, parseCsv, escapeFormula } from '../../src/domain/csv.ts';
import { renderWorker, collectPrecache } from '../../scripts/build-sw.mjs';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const PII = { name: 'Mario Rossi', email: 'mario.rossi@example.com', phone: '+39 333 1234567', ip: '203.0.113.77' };

/** Runs fn with console spied and env set; returns the captured log lines. */
async function spied(env, fn) {
  const saved = { env: { ...process.env }, fetch: globalThis.fetch, out: [console.log, console.info, console.warn, console.error, console.debug] };
  const logs = [];
  Object.assign(process.env, env);
  console.log = console.info = console.warn = console.error = console.debug = (...args) => logs.push(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  try { await fn(); } finally {
    process.env = saved.env;
    globalThis.fetch = saved.fetch;
    [console.log, console.info, console.warn, console.error, console.debug] = saved.out;
  }
  return logs.join('\n');
}
const response = () => {
  const r = { code: 0, body: undefined, headers: {} };
  r.res = { status(c) { r.code = c; return this; }, json(v) { r.body = v; }, setHeader(k, v) { r.headers[k] = v; } };
  return r;
};

// ---- shareUrl allow-list (send-quote) --------------------------------------------------------------
test('shareUrl: only our own https client-area page is mailed; everything else is dropped', async () => {
  const env = { MYLLO_CLIENT_LINKS: '1', PUBLIC_APP_URL: 'https://myllo.tyave.com' };
  const base = { revisionId: randomUUID(), quoteId: 'q', token: 't', dataApiUrl: 'https://d.invalid', env };
  const ok = `https://myllo.tyave.com/c/#${TOKEN}`;
  assert.equal(await getShareUrlForRevision({ ...base, clientShareUrl: ok }), ok);
  for (const hostile of [
    'https://evil.example/c/#x', 'http://myllo.tyave.com/c/#x', 'https://myllo.tyave.com.evil.example/c/#x',
    'https://user:pw@myllo.tyave.com/c/#x', 'https://myllo.tyave.com@evil.example/c/#x', 'https://myllo.tyave.com:8443/c/#x',
    'https://myllo.tyave.com/cx', 'https://myllo.tyave.com/', 'https://myllo.tyave.com/api/send-quote', 'https://myllo.tyave.com/client.html',
    'javascript:alert(1)//https://myllo.tyave.com/c/', 'data:text/html,<script>alert(1)</script>', '//evil.example/c/',
    'https://evil.example/c?next=https://myllo.tyave.com/c/', 'https://myllo.tyave.com\\@evil.example/c/', 'https://xn--myllo-evil.example/c/',
    `https://myllo.tyave.com/c/#${'x'.repeat(600)}`, 42, null, { href: ok },
  ]) {
    const got = await getShareUrlForRevision({ ...base, clientShareUrl: hostile });
    assert.ok(got === null || new URL(got).origin === 'https://myllo.tyave.com' && /^\/c(\/|$)/.test(new URL(got).pathname), `accepted ${String(hostile)} → ${got}`);
    if (got !== null) assert.equal(new URL(got).host, 'myllo.tyave.com');
  }
  assert.equal(await getShareUrlForRevision({ ...base, env: { ...env, MYLLO_CLIENT_LINKS: '0' }, clientShareUrl: ok }), null, 'flag off');
});

// ---- Email headers ---------------------------------------------------------------------------------
test('email: company name and reply-to cannot inject headers, addresses or markup', () => {
  for (const name of ['Banca X\r\nBcc: victim@example.com', 'A" <evil@example.com>, "B', 'Ditta\u2028Bcc: x@y.z', '=?utf-8?b?QmFuY2E=?=', '\u202Eevil']) {
    const header = senderHeader(name, 'Myllo <preventivi@mail.tyave.com>');
    assert.ok(!/[\r\n\u2028\u2029\u202E]/.test(header), `control character in ${JSON.stringify(header)}`);
    assert.match(header, /^"[^"<>@\\]* tramite Myllo" <preventivi@mail\.tyave\.com>$/, header);
  }
  for (const reply of ['a@b.it\r\nBcc: c@d.it', 'a@b.it, c@d.it', '"x"@b.it', 'a@b.it>', '<a@b.it>', 'a b@c.it']) {
    assert.equal(replyToAddress(reply), null, reply);
  }
  const mail = renderQuoteEmail({ brand: { name: '<img src=x onerror=alert(1)>\r\nBcc: x@y.z', phone: '<b>1</b>' }, clientName: '<script>alert(1)</script>', quoteNumber: '7\r\n8', shareUrl: `https://myllo.tyave.com/c/#${TOKEN}"><script>` });
  assert.ok(!/[\r\n]/.test(mail.subject), 'subject is one line');
  assert.ok(!/<script|<img|<b>/i.test(mail.html), 'markup from user data in the HTML');
  assert.ok(mail.html.includes('&lt;script&gt;') && mail.html.includes('&quot;&gt;&lt;script&gt;'), 'escaped');
});

// ---- Public quote: uniform answers, no PII in logs ----------------------------------------------------
const PUBLIC_ENV = { PUBLIC_DATABASE_URL: 'postgresql://myllo_public:synthetic@db.example.invalid/myllo', PUBLIC_IP_HMAC_SECRET: 'synthetic-secret-0123456789' }; // secret-scan:ignore (dati sintetici)
async function publicCall({ token = TOKEN, method = 'GET', body, answer, raw } = {}) {
  const r = response();
  const logs = await spied(PUBLIC_ENV, async () => {
    globalThis.fetch = async (_url, init) => {
      if (raw) return new Response(raw, { status: 200 });
      const { query } = JSON.parse(init.body);
      return new Response(JSON.stringify({ rows: [{ r: answer(query) }] }));
    };
    await publicQuote({ method, headers: { 'x-myllo-share': token, 'x-forwarded-for': PII.ip }, body }, r.res);
  });
  return { ...r, logs };
}

test('public-quote: unknown, malformed, revoked, expired and trashed tokens get the same 404 and body', async () => {
  resetPublic();
  const variants = [
    await publicCall({ token: 'short' }),
    await publicCall({ token: `${TOKEN.slice(0, 42)}%` }),
    await publicCall({ token: "' OR 1=1 --" }),
    // the database already answers not_found for revoked/expired/trashed; extra fields never leak through
    await publicCall({ answer: () => ({ status: 'not_found', revoked_at: '2026-01-01', quote_id: 'q-secret' }) }),
    await publicCall({ method: 'POST', body: { op: 'opened' }, answer: () => ({ status: 'not_found', why: 'expired' }) }),
    await publicCall({ method: 'POST', body: { op: 'respond', kind: 'accept', name: PII.name, termsAccepted: true, consentVersion: 'x' }, token: 'bad' }),
  ];
  for (const v of variants) {
    assert.equal(v.code, 404);
    assert.deepEqual(v.body, { status: 'not_found' });
    assert.equal(v.headers['Cache-Control'], 'no-store');
    assert.equal(v.headers['Referrer-Policy'], 'no-referrer');
  }
  const superseded = await publicCall({ answer: () => ({ status: 'superseded', quote: { subject: 'vecchio' } }) });
  assert.equal(superseded.code, 410);
  assert.deepEqual(superseded.body, { status: 'superseded' }, 'no content of the old revision');
});

test('public-quote: body, token, IP and customer data never reach the logs, even when the database answer is broken', async () => {
  resetPublic();
  const runs = [
    await publicCall({ method: 'POST', body: { op: 'respond', kind: 'question', name: PII.name, message: `Chiamatemi al ${PII.phone} o ${PII.email}` }, answer: () => ({ status: 'ok', kind: 'question' }) }),
    // Broken JSON from the SQL endpoint that contains customer data: the parse error must not be logged verbatim.
    await publicCall({ raw: `{"rows":[{"r":"${PII.name} ${PII.email} non JSON` }),
    await publicCall({ answer: () => `${PII.name} {` }),
  ];
  for (const run of runs) {
    for (const secret of [PII.name, 'Mario', PII.email, PII.phone, PII.ip, TOKEN]) {
      assert.ok(!run.logs.includes(secret), `log contains ${secret}: ${run.logs}`);
    }
  }
  assert.equal(runs[1].code, 502);
});

// ---- Attachments: forged keys, MIME/size, no PII in logs -----------------------------------------------
const STORAGE = { accessKeyId: 'AKIDSYNTHETIC', secretAccessKey: 'synthetic', endpoint: 'https://store.example.invalid', region: 'eu-central-1', bucket: 'attachments' };
test('storage: only server-generated opaque keys can be signed (no traversal, no prefix forging)', async () => {
  const good = `o/${randomUUID()}`;
  assert.match(presignGet(STORAGE, good, 'image/jpeg'), /^https:\/\/store\.example\.invalid\/attachments\/o\/[0-9a-f-]{36}\?/);
  for (const forged of ['o/../secret', `o/${randomUUID()}/../../x`, `ws/ws_userA/${randomUUID()}`, `/o/${randomUUID()}`, `o/${randomUUID().toUpperCase()}`,
    `o/${randomUUID()}?x-id=GetObject`, `o/${randomUUID()}%2F..`, `o/${randomUUID()}\n`, '', `attachments/o/${randomUUID()}`]) {
    assert.throws(() => presignGet(STORAGE, forged, 'image/jpeg'), /STORAGE_KEY_INVALID/, forged);
    assert.throws(() => presignPut(STORAGE, forged, { mime: 'image/jpeg', bytes: 1, sha256Base64: 'x' }), /STORAGE_KEY_INVALID/, forged);
    await assert.rejects(headObject(STORAGE, forged), /STORAGE_KEY_INVALID/);
    await assert.rejects(deleteObject(STORAGE, forged), /STORAGE_KEY_INVALID/);
  }
  // The PUT is bound to the exact type, size and checksum.
  const put = presignPut(STORAGE, good, { mime: 'image/png', bytes: 123, sha256Base64: 'abc=' });
  assert.match(decodeURIComponent(put.url), /X-Amz-SignedHeaders=content-length;content-type;host;x-amz-checksum-sha256/);
});

const ATT_ENV = {
  VITE_NEON_DATA_API_URL: 'https://data.example.invalid', MAINTENANCE_DATABASE_URL: 'postgresql://m:synthetic@db.example.invalid/myllo', // secret-scan:ignore (dati sintetici)
  AWS_ACCESS_KEY_ID: 'AKIDSYNTHETIC', AWS_SECRET_ACCESS_KEY: 'synthetic-secret', AWS_ENDPOINT_URL_S3: 'https://store.example.invalid',
  AWS_REGION: 'eu-central-1', ATTACHMENTS_BUCKET: 'attachments',
};
async function attachmentCall(body, dataApi) {
  const r = response();
  const requests = [];
  const logs = await spied(ATT_ENV, async () => {
    globalThis.fetch = async (url, init = {}) => {
      requests.push({ url: String(url), init });
      return dataApi(new URL(String(url)), init);
    };
    await attachments({ method: 'POST', headers: { authorization: 'Bearer user-b' }, body }, r.res);
  });
  return { ...r, logs, requests };
}

test('attachments: ids are UUIDs (no PostgREST filter injection), forbidden types and sizes are refused before any call', async () => {
  resetAttachments();
  const never = () => { throw new Error('no request expected'); };
  for (const id of ['x', `${randomUUID()}&or=(workspace_id.neq.x)`, `${randomUUID()},id.neq.0`, '*', `${randomUUID()} `]) {
    const r = await attachmentCall({ op: 'url', id }, never);
    assert.equal(r.code, 400, id);
    assert.equal(r.requests.length, 0);
  }
  const sha = createHash('sha256').update('x').digest('hex');
  for (const [mime, kind, status] of [['image/svg+xml', 'reference', 415], ['text/html', 'reference', 415], ['application/pdf', 'reference', 415], ['image/png', 'revision_pdf', 415], ['application/x-msdownload', 'logo', 415]]) {
    const r = await attachmentCall({ op: 'upload', id: randomUUID(), kind, mime, bytes: 10, sha256: sha }, never);
    assert.equal(r.code, status, `${mime}/${kind}`);
  }
  const big = await attachmentCall({ op: 'upload', id: randomUUID(), kind: 'reference', mime: 'image/jpeg', bytes: 10 * 1024 * 1024 + 1, sha256: sha }, never);
  assert.equal(big.code, 413);
});

test('attachments: server-owned columns are never forwarded; a forged object_key from upstream is never signed', async () => {
  resetAttachments();
  const sha = createHash('sha256').update('x').digest('hex');
  const id = randomUUID();
  const r = await attachmentCall({ op: 'upload', id, kind: 'reference', mime: 'image/jpeg', bytes: 10, sha256: sha,
    object_key: 'o/attacker', status: 'ready', pinned: true, created_by: 'someone', workspaceId: 'ws_victim', caption: PII.name },
  (url, init) => {
    const sent = JSON.parse(init.body);
    for (const k of ['object_key', 'status', 'pinned', 'created_by', 'ready_at']) assert.ok(!(k in sent), `${k} forwarded`);
    // RLS refuses a workspace the caller cannot write to.
    return new Response(JSON.stringify({ code: '42501', message: 'new row violates row-level security policy' }), { status: 403 });
  });
  assert.equal(r.code, 404, 'another company is simply not found');
  assert.ok(!r.logs.includes(PII.name));
  // A row whose object_key is not an opaque server key (compromised upstream) is not signed.
  const forged = await attachmentCall({ op: 'url', id }, () => new Response(JSON.stringify([{ id, object_key: 'ws/ws_victim/secret.pdf', mime: 'application/pdf', bytes: 1, sha256: sha, status: 'ready', deleted_at: null }])));
  assert.equal(forged.code, 502);
  assert.ok(!JSON.stringify(forged.body).includes('X-Amz-Signature'));
  assert.ok(!forged.logs.includes('ws_victim'), `the forged key is not logged: ${forged.logs}`);
});

// ---- CSV injection -----------------------------------------------------------------------------------
test('CSV: text cells that a spreadsheet would execute are neutralised; numbers stay numbers; round trip is lossless', () => {
  const hostile = ['=SUM(A1:A9)', '+39 333 1234567', '-2+3', '@SUM(1)', '\t=1+1', '\r=1+1', '=HYPERLINK("http://evil.example","x")', "=cmd|' /C calc'!A0", 'Via Roma; 3', 'Ditta "Colori"', 'àèìòù €'];
  const csv = toCsv([hostile, [-5.5, 0, 1234.5]], { decimals: 2 });
  const [cells, numbers] = parseCsv(csv).map(row => row);
  // On export every dangerous text cell starts with an apostrophe (inside or outside quotes).
  for (const line of csv.replace(/^\uFEFF/, '').split('\r\n')[0].split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const value = line.startsWith('"') ? line.slice(1, -1).replace(/""/g, '"') : line;
    assert.ok(!/^[=+\-@\t\r]/.test(value), `executable cell exported: ${JSON.stringify(value)}`);
  }
  assert.deepEqual(cells, hostile, 'import strips the apostrophe again');
  assert.deepEqual(numbers, ['-5,50', '0,00', '1234,50'], 'numbers are not prefixed');
  assert.equal(escapeFormula('Mario'), 'Mario');
});

test('CSV: the workspace export neutralises hostile customer and quote fields', async () => {
  // Only the pure CSV builders are exercised: the network and IndexedDB modules are stubbed.
  const stub = 'const f = () => undefined; export { f as dataApi, f as activeWorkspaceId, f as rowScope, f as getServerFeatures, f as deleteOwnDatabase, f as pendingCount, f as readCompleteList };';
  const out = await build({ entryPoints: ['src/services/exportWorkspace.ts'], bundle: true, write: false, format: 'esm', platform: 'neutral',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /(integrations\/neon\/client|^\.\/(workspace|db|offline|archiveContract))$/ }, () => ({ path: 'stub', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: stub, loader: 'js' }));
    } }] });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
  const dump = {
    app: 'Myllo', formatVersion: 1, exportedAt: '2026-12-22T00:00:00Z', settings: {}, catalog: [], templates: [],
    clients: [{ id: 'c1', name: '=HYPERLINK("http://evil.example")', address: '@x', city: '+1', zip: '-1', province: '', taxId: '', email: 'a@b.it', phone: '+39 333', pdfLanguage: 'it', createdAt: '' }],
    quotes: [{ id: 'q1', clientId: 'c1', quoteNumber: '=1+1', status: 'sent', createdAt: '', data: { subject: '=WEBSERVICE("http://evil.example")', date: '+1', type: 'GENERICA', totalCost: -10 } }],
  };
  for (const text of [mod.clientsCsv(dump), mod.quotesCsv(dump)]) {
    for (const row of parseCsv(text.replace(/^\uFEFF/, ''), ';').slice(1)) for (const cell of row) assert.equal(typeof cell, 'string');
    const raw = text.replace(/^\uFEFF/, '').split('\r\n').slice(1).join('\n');
    assert.ok(!/(^|;|\n)"?[=+@]/.test(raw), `executable cell in export: ${raw}`);
  }
});

// ---- Service worker and IndexedDB scope -----------------------------------------------------------------
test('service worker: no runtime caching of data, /api and the customer area never cached', () => {
  const worker = renderWorker('v-test', ['/index.html', '/assets/app.js']);
  assert.ok(!/cache\.put|\.put\(/.test(worker), 'runtime cache writes');
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)\) return;/);
  assert.match(worker, /url\.origin !== self\.location\.origin/);
  assert.match(worker, /request\.method !== 'GET'\) return;/);
  const manifest = { 'index.html': { file: 'assets/app.js', isEntry: true }, 'client.html': { file: 'assets/client.js', isEntry: true } };
  const urls = collectPrecache(manifest, '<script src="/assets/app.js"></script>');
  assert.ok(!urls.some(u => u.includes('client')), `customer page precached: ${urls}`);
});

test('IndexedDB scope: two (account, company) pairs never share a database name', async () => {
  const out = await build({ entryPoints: ['src/services/workspaceScope.ts'], bundle: true, write: false, format: 'esm', platform: 'neutral',
    plugins: [{ name: 'prefs', setup(b) { b.onResolve({ filter: /preferences$/ }, () => ({ path: 'p', namespace: 'p' })); b.onLoad({ filter: /.*/, namespace: 'p' }, () => ({ contents: 'export const getPreference=()=>null; export const setPreference=()=>{};', loader: 'js' })); } }] });
  const { workspaceScope, personalWorkspaceId } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
  const users = ['a', 'a~b', 'b', 'a%7Eb', '7f0c9b5e-1d2a-4c8e-9f00-123456789abc', 'a~', '~b'];
  const workspaces = ['b', 'ws_a', 'ws_a~b', '~', 'ws_b'];
  const seen = new Map();
  for (const user of users) {
    for (const ws of [...workspaces, personalWorkspaceId(user)]) {
      const scope = workspaceScope(user, ws);
      const key = `${user} | ${ws === personalWorkspaceId(user) ? '(personal)' : ws}`;
      const other = seen.get(scope);
      assert.ok(other === undefined || other === key, `scope collision "${scope}": ${other} vs ${key}`);
      seen.set(scope, key);
    }
  }
  // The personal workspace of a UUID account keeps today's database name (no local migration).
  assert.equal(workspaceScope('7f0c9b5e-1d2a-4c8e-9f00-123456789abc', 'ws_7f0c9b5e-1d2a-4c8e-9f00-123456789abc'), '7f0c9b5e-1d2a-4c8e-9f00-123456789abc');
});

test('offline cold start: only the identity the server last verified opens a local archive', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/contexts/SessionContext.tsx', 'utf8');
  // Written only from a server answer (null when nobody is signed in), cleared on every sign-out path.
  const writes = [...src.matchAll(/rememberIdentity\(([^)]*\)?)\)/g)].map(m => m[1]);
  assert.deepEqual(writes.filter(w => w !== 'null'), ['next?.user.id ?? null'], `identity written from: ${writes}`);
  assert.ok(writes.filter(w => w === 'null').length >= 2, 'cleared on sign-out and on SIGNED_OUT');
  // Used only when the session cannot be verified, and only if this device holds that account's database.
  assert.match(src, /catch\(async \(\) => \{[\s\S]*?setSessionError\(true\);[\s\S]*?await offlineIdentity\(\)/);
  assert.match(src, /names\.has\(`the_myllo_offline_\$\{userScope\(id\)\}`\)/);
  // Never a token or document data: the stored value is the user id alone.
  assert.match(src, /localStorage\.setItem\(VERIFIED_IDENTITY_KEY, id\)/);
});
