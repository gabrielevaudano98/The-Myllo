import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { resetRateLimit } from '../api/send-quote.ts';
import { resetIdempotencyStore } from '../api/_lib/idempotency.ts';
import { senderHeader, replyToAddress, renderQuoteEmail, inlineLogo } from '../api/_lib/emailTemplates.ts';
import { getShareUrlForRevision } from '../api/_lib/shareLink.ts';
import { toDeliveryEvents, undeliveredQuoteIds, undeliveredLabel } from '../src/domain/delivery.ts';

test.beforeEach(() => { resetIdempotencyStore(); resetRateLimit(); });

const API = 'https://neon.example.invalid';
const company = { name: 'Rossi\r\nBcc: x@evil.test "Colori" <srl>', email: 'info@rossi.example.com', phone: '333 1234567', logo: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png' } };
const quoteData = { id: 'q1', type: 'GENERICA', discount: 0, totalCost: 100, workItems: [{ id: 'w', name: 'Prova', price: 100, qty: 1, billing: 'fixed' }] };
const request = { clientId: 'c1', quoteId: 'q1', fileName: 'p.pdf', pdfBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  expectedEmail: 'mario@cliente.example.com', expectedQuoteNumber: '7', expectedTotalCents: 10000, idempotencyKey: 'send-email-0123456789abcdef' };

async function send({ body = {}, rpc = {}, settings = company, env = {} } = {}) {
  const keys = ['VITE_NEON_DATA_API_URL', 'RESEND_API_KEY', 'MYLLO_CLIENT_LINKS', 'VERCEL_ENV', 'RESEND_FROM_EMAIL'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, { VITE_NEON_DATA_API_URL: API, RESEND_API_KEY: 'synthetic', ...env });
  const calls = [], logs = [];
  const prev = globalThis.fetch, out = [console.log, console.warn, console.error];
  console.log = console.warn = console.error = line => logs.push(String(line));
  const answers = {
    myllo_take_send_slot: [0, 200],
    myllo_record_revision: [{ id: '11111111-1111-4111-8111-111111111111', revision_no: 2 }, 200],
    ...rpc,
  };
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    calls.push({ url: u, body: opts?.body ? JSON.parse(opts.body) : null });
    if (u.startsWith(`${API}/clients`)) return new Response(JSON.stringify([{ id: 'c1', name: 'Mario Bianchi', email: 'mario@cliente.example.com' }]));
    if (u.startsWith(`${API}/quotes`)) return new Response(JSON.stringify([{ id: 'q1', quote_number: 7, workspace_id: 'ws_1', quote_data: quoteData }]));
    if (u.startsWith(`${API}/company_settings`)) return new Response(JSON.stringify([{ settings }]));
    if (u.startsWith(`${API}/rpc/`)) { const [value, status] = answers[u.split('/rpc/')[1]]; return new Response(JSON.stringify(value), { status }); }
    if (u === `${API}/quote_deliveries`) return new Response(null, { status: 201 });
    return new Response('{"id":"msg_1"}', { status: 200 });
  };
  let status, response;
  const res = { status(c) { status = c; return this; }, json(v) { response = v; }, setHeader() {} };
  try { await handler({ method: 'POST', headers: { authorization: `Bearer x.${Buffer.from('{"sub":"user-1"}').toString('base64url')}.x` }, body: { ...request, ...body } }, res); }
  finally {
    globalThis.fetch = prev; [console.log, console.warn, console.error] = out;
    for (const k of keys) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
  const find = part => calls.find(c => c.url.includes(part));
  return { status, response, calls, logs: logs.join('\n'), mail: find('api.resend.com')?.body, revision: find('myllo_record_revision')?.body, record: find('/quote_deliveries')?.body };
}

test('the email carries the artisan brand, a safe sender and Reply-To; no tracking', async () => {
  const r = await send();
  assert.equal(r.status, 200);
  assert.equal(r.mail.from, '"Rossi Bcc: x evil.test Colori srl tramite Myllo" <preventivi@mail.tyave.com>');
  assert.equal(r.mail.reply_to, 'info@rossi.example.com');
  assert.ok(!/[\r\n]/.test(r.mail.from + r.mail.subject));
  assert.match(r.mail.html, /lang="it"/);
  assert.match(r.mail.html, /cid:company-logo/);
  assert.equal(r.mail.html.match(/<img/g).length, 1);
  assert.match(r.mail.text, /preventivo n\. 7/);
  assert.match(r.mail.text, /Inviato con Myllo$/);
  assert.deepEqual(r.mail.attachments.map(a => a.filename), ['p.pdf', 'logo.png']);
});

test('the revision is recorded before the provider is called and linked to the send', async () => {
  const r = await send();
  const order = r.calls.map(c => c.url);
  assert.ok(order.findIndex(u => u.includes('record_revision')) < order.findIndex(u => u.includes('resend')));
  assert.equal(r.revision.p_channel, 'email');
  assert.equal(r.revision.p_printed_ref, '7');
  assert.deepEqual(r.revision.p_totals, { subtotal: 10000, discount: 0, net: 10000, vat: null, gross: null });
  assert.deepEqual(r.revision.p_quote_snapshot, quoteData);
  assert.match(r.revision.p_pdf_sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.record.revision_id, r.response.revisionId);
  assert.equal(r.response.revisionNo, 2);
});

test('a retry reuses the revision id; a given revision id is used as is', async () => {
  const first = await send();
  resetIdempotencyStore();
  const again = await send();
  assert.equal(first.revision.p_revision_id, again.revision.p_revision_id);
  resetIdempotencyStore();
  const given = await send({ body: { revisionId: '22222222-2222-4222-8222-222222222222' } });
  assert.equal(given.revision.p_revision_id, '22222222-2222-4222-8222-222222222222');
});

test('revision not recordable: nothing is sent; migration absent: sent without it', async () => {
  const failed = await send({ rpc: { myllo_record_revision: [{ code: 'XX000' }, 500] } });
  assert.deepEqual([failed.status, failed.response.code, failed.response.retry], [503, 'REVISION_NOT_RECORDED', 'safe']);
  assert.equal(failed.mail, undefined);
  const absent = await send({ rpc: { myllo_record_revision: [{ code: 'PGRST202' }, 404] } });
  assert.equal(absent.status, 200);
  assert.equal(absent.response.revisionId, undefined);
  assert.equal(absent.record.revision_id, undefined);
});

test('the persistent company limit refuses before recording or sending', async () => {
  const r = await send({ rpc: { myllo_take_send_slot: [30, 200] } });
  assert.deepEqual([r.status, r.response.code, r.response.retry], [429, 'RATE_LIMITED', 'safe']);
  assert.equal(r.mail, undefined);
  assert.equal(r.revision, undefined);
});

test('the client link is included only behind the flag and only for our own client area', async () => {
  const shareUrl = 'https://myllo.tyave.com/c/abc123';
  assert.ok((await send({ body: { shareUrl }, env: { MYLLO_CLIENT_LINKS: '1' } })).mail.text.includes(shareUrl));
  resetIdempotencyStore();
  assert.ok(!(await send({ body: { shareUrl } })).mail.text.includes(shareUrl));
  const ask = clientShareUrl => getShareUrlForRevision({ clientShareUrl, env: { MYLLO_CLIENT_LINKS: '1' } });
  for (const bad of ['https://evil.test/c/x', 'http://myllo.tyave.com/c/x', 'https://myllo.tyave.com/other', 'https://a@myllo.tyave.com/c/x', 'javascript:alert(1)', 5]) {
    assert.equal(await ask(bad), null);
  }
});

test('logs carry no addresses or names, on success and on failure', async () => {
  const runs = [await send(), await send({ rpc: { myllo_record_revision: [{ code: 'XX000', message: 'Mario Bianchi' }, 500] }, body: { idempotencyKey: 'send-email-ffffffffffffffff' } })];
  for (const r of runs) for (const secret of ['mario', 'Bianchi', 'Rossi', 'info@']) assert.ok(!r.logs.includes(secret), secret);
  assert.ok(runs[1].logs.length > 0);
});

test('sender, reply-to and logo sanitising', () => {
  assert.equal(senderHeader('', 'The Myllo <a@x.it>'), 'Myllo <a@x.it>');
  assert.equal(senderHeader('A\u202E"<b>\u2028C', 'a@x.it'), '"A b C tramite Myllo" <a@x.it>');
  assert.equal(senderHeader('x'.repeat(200)).indexOf(' tramite Myllo"'), 61);
  assert.equal(replyToAddress('a@x.it\r\nBcc: z@y.it'), null);
  assert.equal(inlineLogo({ dataUrl: 'data:image/svg+xml;base64,AAAA' }), null);
  assert.ok(renderQuoteEmail({ brand: {}, clientName: '<b>', quoteNumber: '1' }).html.includes('&lt;b&gt;'));
});

test('timeline and Home helpers', () => {
  const row = (id, quote_id, status, day, extra) => ({ id, quote_id, status, created_at: `2026-12-${day}T10:00:00Z`, ...extra });
  const rows = [row('a', 'q1', 'bounced', 10, { delivery_reason: 'invalid_address' }), row('b', 'q1', 'delivered', 11), row('c', 'q2', 'failed', 12)];
  const events = toDeliveryEvents(rows.slice(0, 2), 'mario@cliente.example.com');
  assert.deepEqual(events.map(e => [e.state, e.to, e.reason]), [['delivered', 'mario@…', undefined], ['bounced', 'mario@…', 'indirizzo inesistente']]);
  assert.deepEqual(undeliveredQuoteIds(rows), ['q2']);
  assert.equal(undeliveredLabel(1), '1 email non consegnata');
  assert.equal(undeliveredLabel(0), null);
});
