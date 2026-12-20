import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/send-quote.ts';

const body = {
  clientId: 'fixture-client', quoteId: 'fixture-quote', fileName: 'preventivo.pdf',
  pdfBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  expectedEmail: 'fixture@example.com', expectedQuoteNumber: '42',
};
async function simulate(overrides = {}, { email = 'fixture@example.com', number = 42, accept = true, providerStatus, unreachable = false, providerBody = '{"id":"msg_synthetic-1"}' } = {}) {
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
    if (value.startsWith('https://neon.example.invalid/quotes')) return new Response(JSON.stringify([{ id: 'fixture-quote', quote_number: number }]));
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
  try { await handler({ method: 'POST', headers: { authorization: 'Bearer fixture-only' }, body: { ...body, ...overrides } }, res); }
  finally {
    globalThis.fetch = previous;
    console.error = previousError;
    if (oldDataUrl === undefined) delete process.env.VITE_NEON_DATA_API_URL; else process.env.VITE_NEON_DATA_API_URL = oldDataUrl;
    if (oldResend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldResend;
  }
  return { status, response, sends: calls.filter(c => c.url === 'https://api.resend.com/emails') };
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
    sent: true, status: 'accepted', recipient: 'fixture@example.com', quoteId: 'fixture-quote', quoteNumber: '42',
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
