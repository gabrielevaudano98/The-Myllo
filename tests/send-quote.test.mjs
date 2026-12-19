import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/send-quote.ts';

const body = {
  clientId: 'fixture-client', quoteId: 'fixture-quote', fileName: 'preventivo.pdf',
  pdfBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
  expectedEmail: 'fixture@example.com', expectedQuoteNumber: '42',
};
async function simulate(overrides = {}, { email = 'fixture@example.com', number = 42, accept = true } = {}) {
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
    if (value === 'https://api.resend.com/emails') return new Response('{}', { status: accept ? 200 : 400 });
    throw new Error('Unexpected request in isolated test');
  };
  let status, response;
  const res = { status(code) { status = code; return this; }, json(value) { response = value; } };
  try { await handler({ method: 'POST', headers: { authorization: 'Bearer fixture-only' }, body: { ...body, ...overrides } }, res); }
  finally {
    globalThis.fetch = previous;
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
  assert.deepEqual(result.response, { sent: true, recipient: 'fixture@example.com', quoteNumber: '42' });
  assert.deepEqual(JSON.parse(result.sends[0].opts.body).to, ['fixture@example.com']);
});
test('provider rejection cannot report success', async () => {
  const result = await simulate({}, { accept: false });
  assert.equal(result.status, 502);
  assert.equal(result.response.sent, undefined);
});
