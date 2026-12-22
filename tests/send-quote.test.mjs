import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { RATE_LIMIT_MAX, resetRateLimit } from '../api/send-quote.ts';
import { resetIdempotencyStore } from '../api/_lib/idempotency.ts';
import { sendIdempotencyKey } from '../src/domain/sendIdempotency.ts';

test.beforeEach(() => { resetIdempotencyStore(); resetRateLimit(); });

const body = {
  clientId: 'fixture-client', quoteId: 'fixture-quote', fileName: 'preventivo.pdf',
  pdfBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  expectedEmail: 'fixture@example.com', expectedQuoteNumber: '42',
  idempotencyKey: 'send-0123456789abcdef0123', expectedTotalCents: 10000,
};
// Synthetic synchronized quote: one fixed row of 100,00 € (10000 cents), no discount.
const storedQuote = { id: 'fixture-quote', type: 'GENERICA', date: '20/12/2026', discount: 0, totalCost: 100, schemaVersion: 1,
  workItems: [{ id: 'w1', name: 'Tinteggiatura', price: 100, qty: 1, billing: 'fixed' }] };
async function simulate(overrides = {}, { email = 'fixture@example.com', number = 42, accept = true, recordStatus = 201, providerStatus, unreachable = false, providerBody = '{"id":"msg_synthetic-1"}', quoteData = storedQuote, workspaceId, authorization = 'Bearer fixture-only' } = {}) {
  const calls = [];
  const previous = globalThis.fetch;
  const oldDataUrl = process.env.VITE_NEON_DATA_API_URL;
  const oldResend = process.env.RESEND_API_KEY;
  process.env.VITE_NEON_DATA_API_URL = 'https://neon.example.invalid';
  process.env.RESEND_API_KEY = 'synthetic-only';
  globalThis.fetch = async (url, opts) => {
    const value = String(url);
    calls.push({ url: value, opts });
    if (value.startsWith('https://neon.example.invalid/clients')) return new Response(JSON.stringify([{ id: 'fixture-client', name: 'Cliente test', email }]));
    if (value.startsWith('https://neon.example.invalid/quotes')) return new Response(JSON.stringify([{ id: 'fixture-quote', user_id: 'user-1', quote_number: number, quote_data: quoteData, workspace_id: workspaceId }]));
    if (value.startsWith('https://neon.example.invalid/company_settings')) return new Response('[]');
    if (value.startsWith('https://neon.example.invalid/rpc/')) return new Response('{"code":"PGRST202"}', { status: 404 });
    if (value === 'https://neon.example.invalid/quote_deliveries') return new Response(null, { status: recordStatus });
    if (value === 'https://api.resend.com/emails') {
      if (unreachable) throw new TypeError('synthetic network failure');
      return new Response(providerBody, { status: providerStatus ?? (accept ? 200 : 400) });
    }
    throw new Error('Unexpected request in isolated test');
  };
  let status, response;
  const res = { status(code) { status = code; return this; }, json(value) { response = value; } };
  const previousError = console.error;
  console.error = () => {};
  try { await handler({ method: 'POST', headers: { authorization }, body: { ...body, ...overrides } }, res); }
  finally {
    globalThis.fetch = previous;
    console.error = previousError;
    if (oldDataUrl === undefined) delete process.env.VITE_NEON_DATA_API_URL; else process.env.VITE_NEON_DATA_API_URL = oldDataUrl;
    if (oldResend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldResend;
  }
  return { status, response, calls, sends: calls.filter(c => c.url === 'https://api.resend.com/emails'), records: calls.filter(c => c.url.endsWith('/quote_deliveries')) };
}
test('changed or unsynchronized preview recipient stops delivery', async () => {
  const result = await simulate({}, { email: 'different@example.com' });
  assert.equal(result.status, 409);
  assert.equal(result.sends.length, 0);
});
test('unassigned or mismatched preview number stops delivery', async () => {
  for (const n of [null, '41']) {
    const result = await simulate({ expectedQuoteNumber: n });
    assert.equal(result.status, 409);
    assert.equal(result.sends.length, 0);
  }
});
test('confirmed recipient is the authoritative one; accepted does not claim delivery', async () => {
  const result = await simulate();
  assert.equal(result.status, 200);
  const pdf = Buffer.from(body.pdfBase64, 'base64');
  assert.deepEqual(result.response, {
    sent: true, status: 'accepted', deliveryStatus: 'accepted', record: 'saved', recipient: 'fixture@example.com', quoteId: 'fixture-quote', quoteNumber: '42',
    document: { sha256: (await import('node:crypto')).createHash('sha256').update(body.pdfBase64).digest('hex').slice(0, 16), bytes: pdf.length },
    messageId: 'msg_synthetic-1',
  });
  assert.equal(result.response.delivered, undefined);
  assert.deepEqual(JSON.parse(result.sends[0].opts.body).to, ['fixture@example.com']);
});
test('provider rejection cannot report success', async () => {
  const result = await simulate({}, { accept: false });
  assert.equal(result.status, 502);
  assert.equal(result.response.sent, false);
});

test('contact changed on another device: refused with a review hint and nothing sent', async () => {
  const result = await simulate({}, { email: 'changed@example.com' });
  assert.equal(result.status, 409);
  assert.deepEqual([result.response.sent, result.response.code, result.response.retry], [false, 'RECIPIENT_CHANGED', 'after-review']);
  assert.ok(!JSON.stringify(result.response).includes('changed@example.com'));
  assert.equal(result.sends.length, 0);
});
test('recipient comparison ignores case and spacing only', async () => {
  const result = await simulate({ expectedEmail: ' Fixture@Example.com ' });
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.sends[0].opts.body).to, ['fixture@example.com']);
});
test('client without email on the server is refused even when the device still had one', async () => {
  const result = await simulate({}, { email: '' });
  assert.equal(result.status, 409);
  assert.equal(result.response.code, 'RECIPIENT_MISSING');
  assert.equal(result.sends.length, 0);
});
test('a request without a confirmed recipient or number never sends', async () => {
  for (const overrides of [{ expectedEmail: undefined }, { expectedEmail: '' }, { expectedQuoteNumber: undefined }]) {
    const result = await simulate(overrides);
    assert.ok(result.status === 400 || result.status === 409);
    assert.equal(result.response.sent, false);
    assert.equal(result.sends.length, 0);
  }
});
test('stale PDF number is refused with the number code', async () => {
  const result = await simulate({ expectedQuoteNumber: '41' });
  assert.equal(result.response.code, 'QUOTE_NUMBER_CHANGED');
  assert.equal(result.sends.length, 0);
});
test('Resend unavailable is reported as not accepted and safe to retry', async () => {
  for (const providerStatus of [500, 503, 429]) {
    const result = await simulate({}, { providerStatus });
    assert.equal(result.status, 503);
    assert.deepEqual([result.response.sent, result.response.code, result.response.retry], [false, 'EMAIL_PROVIDER_UNAVAILABLE', 'safe']);
  }
});
test('Resend unreachable mid-request is an unknown outcome, not a failure to retry blindly', async () => {
  const result = await simulate({}, { unreachable: true });
  assert.equal(result.status, 504);
  assert.deepEqual([result.response.sent, result.response.code, result.response.retry], [false, 'EMAIL_UNCONFIRMED', 'verify']);
});
test('provider rejection is not sent and safe to retry', async () => {
  const result = await simulate({}, { accept: false });
  assert.deepEqual([result.response.sent, result.response.code, result.response.retry], [false, 'EMAIL_REJECTED', 'safe']);
});

test('the provider receives a scoped Idempotency-Key header', async () => {
  const result = await simulate();
  const key = result.sends[0].opts.headers['Idempotency-Key'];
  assert.match(key, /^myllo-quote\/[0-9a-f]{64}$/);
  assert.ok(key.length <= 256);
});
test('a missing or malformed idempotency key never sends', async () => {
  for (const idempotencyKey of [undefined, '', 'short', 'x'.repeat(200), 'bad key with spaces!!']) {
    const result = await simulate({ idempotencyKey });
    assert.equal(result.status, 400);
    assert.deepEqual([result.response.sent, result.response.code, result.response.retry], [false, 'IDEMPOTENCY_KEY_INVALID', 'safe']);
    assert.equal(result.sends.length, 0);
  }
});
test('invalid recipients are refused server-side before any send', async () => {
  for (const email of ['a@b', 'two@example.com,other@example.com', 'x y@example.com', 'a@example.com\r\nBcc: z@example.com']) {
    const result = await simulate({ expectedEmail: email }, { email });
    assert.equal(result.response.code, 'RECIPIENT_INVALID');
    assert.equal(result.sends.length, 0);
  }
});
test('duplicate request with the same key returns the original result and does not call the provider again', async () => {
  const first = await simulate();
  assert.equal(first.sends.length, 1);
  const second = await simulate();
  assert.equal(second.status, 200);
  assert.equal(second.sends.length, 0);
  assert.equal(second.response.duplicate, true);
  assert.equal(second.response.messageId, first.response.messageId);
});
test('same key with a different document is refused, a new key sends again', async () => {
  await simulate();
  const other = await simulate({ pdfBase64: Buffer.from('%PDF-1.4\nother\n%%EOF').toString('base64') });
  assert.equal(other.response.code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(other.sends.length, 0);
  const fresh = await simulate({ idempotencyKey: 'send-fedcba9876543210fedc' });
  assert.equal(fresh.sends.length, 1);
});
test('a failed attempt is retried with the same key', async () => {
  const failed = await simulate({}, { providerStatus: 503 });
  assert.equal(failed.response.retry, 'safe');
  const retry = await simulate();
  assert.equal(retry.sends.length, 1);
  assert.equal(retry.response.sent, true);
});
test('concurrent duplicate is held while the first is in flight', async () => {
  const { claim, complete, release } = await import('../api/_lib/idempotency.ts');
  assert.equal(claim('k1', 'f').kind, 'new');
  assert.equal(claim('k1', 'f').kind, 'in-progress');
  assert.equal(claim('k1', 'other').kind, 'conflict');
  release('k1');
  assert.equal(claim('k1', 'f').kind, 'new');
  complete('k1', { sent: true });
  assert.equal(claim('k1', 'f').kind, 'duplicate');
  assert.equal(claim('k1', 'f', Date.now() + 25 * 3600_000).kind, 'new');
});
test('provider idempotency conflicts are mapped, never reported as sent', async () => {
  const inProgress = await simulate({}, { providerStatus: 409, providerBody: '{"name":"concurrent_idempotent_requests"}' });
  assert.deepEqual([inProgress.response.code, inProgress.response.retry], ['SEND_IN_PROGRESS', 'verify']);
  const reused = await simulate({}, { providerStatus: 409, providerBody: '{"name":"invalid_idempotent_request"}' });
  assert.equal(reused.response.code, 'IDEMPOTENCY_KEY_REUSED');
});
test('client key is stable for the same attempt and changes with content, recipient and deliberate resend', async () => {
  const k = await sendIdempotencyKey('q1', 'AAAA', 'A@x.it');
  assert.equal(k, await sendIdempotencyKey('q1', 'AAAA', ' a@x.it '));
  assert.notEqual(k, await sendIdempotencyKey('q1', 'AAAB', 'a@x.it'));
  assert.notEqual(k, await sendIdempotencyKey('q1', 'AAAA', 'b@x.it'));
  assert.notEqual(k, await sendIdempotencyKey('q1', 'AAAA', 'a@x.it', 1));
  assert.match(k, /^send-[0-9a-f]{48}$/);
});

test('accepted send is recorded with the caller token, owner and no recipient', async () => {
  const result = await simulate();
  assert.equal(result.records.length, 1);
  const call = result.records[0];
  assert.equal(call.opts.method, 'POST');
  assert.equal(call.opts.headers.Authorization, 'Bearer fixture-only');
  assert.equal(call.opts.headers.Prefer, 'return=minimal');
  const row = JSON.parse(call.opts.body);
  assert.deepEqual(row, {
    user_id: 'user-1', quote_id: 'fixture-quote', client_id: 'fixture-client', provider: 'resend',
    provider_message_id: 'msg_synthetic-1', idempotency_key: body.idempotencyKey, status: 'accepted',
    document_sha256: result.response.document.sha256, document_bytes: result.response.document.bytes,
  });
  assert.ok(!call.opts.body.includes('fixture@example.com'));
  assert.ok(!call.opts.body.includes('Cliente test'));
});
test('record failure keeps the sent email a success and says so', async () => {
  const result = await simulate({}, { recordStatus: 500 });
  assert.equal(result.status, 200);
  assert.equal(result.response.sent, true);
  assert.equal(result.response.record, 'failed');
  assert.equal(result.response.deliveryStatus, 'accepted');
});
test('provider rejection records nothing', async () => {
  const result = await simulate({}, { accept: false });
  assert.equal(result.records.length, 0);
});

test('server recomputes the synchronized total and refuses a PDF with a different one (#28)', async () => {
  const result = await simulate({ expectedTotalCents: 9999 });
  assert.equal(result.status, 409);
  assert.equal(result.response.code, 'QUOTE_TOTAL_MISMATCH');
  assert.equal(result.response.sent, false);
  assert.equal(result.response.retry, 'after-review');
  assert.equal(result.sends.length, 0);
  assert.equal(result.records.length, 0);
});
test('a stored edit the PDF does not reflect stops the send (#28)', async () => {
  const edited = { ...storedQuote, discount: 10 };
  const result = await simulate({}, { quoteData: edited });
  assert.equal(result.response.code, 'QUOTE_TOTAL_MISMATCH');
  assert.equal(result.sends.length, 0);
  const regenerated = await simulate({ expectedTotalCents: 9000, idempotencyKey: 'send-0123456789abcdef9999' }, { quoteData: edited });
  assert.equal(regenerated.status, 200);
  assert.equal(regenerated.sends.length, 1);
});
test('invalid declared total is refused before contacting the provider (#28)', async () => {
  for (const value of [null, -1, 100.5, '10000', Number.MAX_SAFE_INTEGER + 2]) {
    const result = await simulate({ expectedTotalCents: value });
    assert.equal(result.status, 400);
    assert.equal(result.response.code, 'QUOTE_TOTAL_INVALID');
    assert.equal(result.sends.length, 0);
  }
});
test('unreadable or non-finalizable stored quote stops the send (#28)', async () => {
  for (const [quoteData, code] of [[null, 'QUOTE_DATA_INVALID'], ['testo', 'QUOTE_DATA_INVALID'], [{ ...storedQuote, type: 'ALTRO' }, 'QUOTE_DATA_INVALID'], [{ ...storedQuote, workItems: [] }, 'QUOTE_NOT_FINALIZABLE']]) {
    const result = await simulate({}, { quoteData });
    assert.equal(result.status, 409);
    assert.equal(result.response.code, code);
    assert.equal(result.sends.length, 0);
  }
});
test('a client without expectedTotalCents still has its stored quote validated (#28)', async () => {
  const ok = await simulate({ expectedTotalCents: undefined });
  assert.equal(ok.status, 200);
  const broken = await simulate({ expectedTotalCents: undefined, idempotencyKey: 'send-0123456789abcdef7777' }, { quoteData: { ...storedQuote, workItems: [] } });
  assert.equal(broken.response.code, 'QUOTE_NOT_FINALIZABLE');
  assert.equal(broken.sends.length, 0);
});
test('the stored quote is requested with its data', async () => {
  const result = await simulate();
  const quoteCall = result.calls.find(c => c.url.startsWith('https://neon.example.invalid/quotes'));
  assert.equal(new URL(quoteCall.url).searchParams.get('select'), '*');
});

// #55: the record belongs to the sender and to the quote's workspace.
test('the delivery is recorded with the sender and the workspace of the quote', async () => {
  const authorization = `Bearer x.${Buffer.from(JSON.stringify({ sub: 'collaborator' })).toString('base64url')}.x`;
  const shared = JSON.parse((await simulate({}, { authorization, workspaceId: 'ws_user-1' })).records[0].opts.body);
  assert.equal(shared.user_id, 'collaborator');
  assert.equal(shared.workspace_id, 'ws_user-1');
  resetIdempotencyStore();
  const before0004 = JSON.parse((await simulate()).records[0].opts.body);
  assert.equal(before0004.user_id, 'user-1');
  assert.ok(!('workspace_id' in before0004));
});
