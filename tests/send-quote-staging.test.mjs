import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { resetRateLimit } from '../api/send-quote.ts';
import { recordedMessages, isAllowlisted } from '../api/_lib/mailTransport.ts';

const pdf = Buffer.from('%PDF-1.4\nSYNTHETIC-MARKER\n%%EOF').toString('base64');
let seq = 0;
test.beforeEach(() => resetRateLimit());
const body = { clientId: 'c1', quoteId: 'q1', fileName: 'p.pdf', pdfBase64: pdf };
const KEYS = ['VERCEL_ENV', 'EMAIL_TEST_ALLOWLIST', 'EMAIL_TRANSPORT', 'EMAIL_SIMULATOR_OUTCOME', 'RESEND_API_KEY', 'VITE_NEON_DATA_API_URL'];

async function run(env, email = 'qa@staging.example.invalid') {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { VITE_NEON_DATA_API_URL: 'https://neon.example.invalid', ...env });
  const prevFetch = globalThis.fetch, prevErr = console.error, prevLog = console.log;
  const logs = [], external = [];
  console.error = (...a) => logs.push(a.map(String).join(' '));
  console.log = (...a) => logs.push(a.map(String).join(' '));
  globalThis.fetch = async (url) => {
    const v = String(url);
    if (v.startsWith('https://neon.example.invalid/clients')) return new Response(JSON.stringify([{ id: 'c1', name: 'Test', email }]));
    if (v.startsWith('https://neon.example.invalid/quotes')) return new Response(JSON.stringify([{ id: 'q1', quote_number: 7, quote_data: { id: 'q1', type: 'GENERICA', discount: 0, totalCost: 50, workItems: [{ id: 'w', name: 'Prova', price: 50, qty: 1, billing: 'fixed' }] } }]));
    if (v.startsWith('https://neon.example.invalid/company_settings')) return new Response('[]');
    if (v.startsWith('https://neon.example.invalid/rpc/')) return new Response('{}', { status: 404 });
    external.push(v);
    return new Response('{}', { status: 200 });
  };
  let status, response;
  const res = { status(c) { status = c; return this; }, json(v) { response = v; } };
  try { await handler({ method: 'POST', headers: { authorization: 'Bearer x' }, body: { ...body, expectedEmail: email, expectedQuoteNumber: '7', idempotencyKey: `send-staging-${++seq}-0123456789` } }, res); }
  finally {
    globalThis.fetch = prevFetch; console.error = prevErr; console.log = prevLog;
    for (const k of KEYS) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
  return { status, response, logs, external };
}

test('preview without allowlist records locally and contacts no provider', async () => {
  recordedMessages.length = 0;
  const r = await run({ VERCEL_ENV: 'preview' });
  assert.equal(r.status, 200);
  assert.equal(r.response.simulated, true);
  assert.deepEqual(r.external, []);
  assert.equal(recordedMessages.length, 1);
  assert.equal(recordedMessages[0].outcome, 'accepted');
  assert.ok(!JSON.stringify(recordedMessages).includes(pdf));
});

test('simulated timeout, rejection and retry', async () => {
  recordedMessages.length = 0;
  const t = await run({ VERCEL_ENV: 'preview', EMAIL_SIMULATOR_OUTCOME: 'timeout' });
  assert.equal(t.status, 504); assert.equal(t.response.code, 'EMAIL_TIMEOUT');
  const j = await run({ VERCEL_ENV: 'preview', EMAIL_SIMULATOR_OUTCOME: 'reject' });
  assert.equal(j.status, 502); assert.equal(j.response.code, 'EMAIL_REJECTED');
  const r = await run({ VERCEL_ENV: 'preview', EMAIL_SIMULATOR_OUTCOME: 'retry' });
  assert.equal(r.status, 200);
  assert.deepEqual([t, j, r].flatMap((x) => x.external), []);
});

test('out-of-list address is blocked and never contacted', async () => {
  const r = await run({ VERCEL_ENV: 'preview', RESEND_API_KEY: 'k', EMAIL_TEST_ALLOWLIST: 'ok@example.invalid, @qa.example.invalid' }, 'other@example.invalid');
  assert.equal(r.status, 403);
  assert.equal(r.response.code, 'EMAIL_RECIPIENT_NOT_ALLOWED');
  assert.deepEqual(r.external, []);
});

test('allowlisted address (exact or domain) sends for real from preview', async () => {
  for (const email of ['ok@example.invalid', 'Someone@QA.example.invalid']) {
    const r = await run({ VERCEL_ENV: 'preview', RESEND_API_KEY: 'k', EMAIL_TEST_ALLOWLIST: 'ok@example.invalid,@qa.example.invalid' }, email);
    assert.equal(r.status, 200);
    assert.deepEqual(r.external, ['https://api.resend.com/emails']);
  }
  assert.equal(isAllowlisted('a@evilqa.example.invalid', '@qa.example.invalid'), false);
});

test('production never uses the simulator even if configured', async () => {
  recordedMessages.length = 0;
  const r = await run({ VERCEL_ENV: 'production', RESEND_API_KEY: 'k', EMAIL_TRANSPORT: 'simulator', EMAIL_SIMULATOR_OUTCOME: 'reject', EMAIL_TEST_ALLOWLIST: 'x@example.invalid' });
  assert.equal(r.status, 200);
  assert.equal(r.response.simulated, undefined);
  assert.deepEqual(r.external, ['https://api.resend.com/emails']);
  assert.equal(recordedMessages.length, 0);
});

test('logs never contain the PDF payload', async () => {
  const outs = [];
  for (const o of ['reject', 'timeout']) outs.push(await run({ VERCEL_ENV: 'preview', EMAIL_SIMULATOR_OUTCOME: o }));
  outs.push(await run({ VERCEL_ENV: 'preview', RESEND_API_KEY: 'k', EMAIL_TEST_ALLOWLIST: 'z@example.invalid' }, 'o@example.invalid'));
  for (const o of outs) assert.ok(o.logs.length > 0 && !o.logs.join('\n').includes(pdf.slice(0, 20)));
});
