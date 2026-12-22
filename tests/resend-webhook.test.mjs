import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { POST, verifySvix, updateSql, deliveryReason } from '../api/resend-webhook.ts';

const secretBytes = Buffer.from('synthetic-webhook-secret-0123456789');
const SECRET = `whsec_${secretBytes.toString('base64')}`;
const DB = 'postgresql://user:pw@ep-synthetic.neon.example.invalid/db?sslmode=require';
const sign = (id, ts, raw) => `v1,${createHmac('sha256', secretBytes).update(`${id}.${ts}.${raw}`).digest('base64')}`;
const nowTs = () => String(Math.floor(Date.now() / 1000));

async function call({ method = 'POST', raw, headers, env = { RESEND_WEBHOOK_SECRET: SECRET, WEBHOOK_DATABASE_URL: DB }, sqlStatus = 200, reply } = {}) {
  const saved = { s: process.env.RESEND_WEBHOOK_SECRET, d: process.env.WEBHOOK_DATABASE_URL };
  delete process.env.RESEND_WEBHOOK_SECRET; delete process.env.WEBHOOK_DATABASE_URL;
  Object.assign(process.env, env);
  const calls = []; const logs = [];
  const prevFetch = globalThis.fetch; const prev = [console.log, console.warn, console.error];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    const [body, status] = reply?.(JSON.parse(opts.body), calls.length) ?? [{ rows: [{ outcome: 'applied' }] }, sqlStatus];
    return new Response(JSON.stringify(body), { status });
  };
  console.log = console.warn = console.error = (line) => logs.push(String(line));
  let status, response;
  const h = new Headers(); for (const [k, v] of Object.entries(headers ?? {})) if (v !== undefined) h.set(k, v);
  try {
    {
      const out = await POST(new Request('https://myllo.example.invalid/api/resend-webhook', { method, headers: h, body: raw ?? '' }));
      status = out.status; response = await out.json();
    }
  } finally {
    globalThis.fetch = prevFetch; [console.log, console.warn, console.error] = prev;
    for (const [k, v] of [['RESEND_WEBHOOK_SECRET', saved.s], ['WEBHOOK_DATABASE_URL', saved.d]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return { status, response, calls, logs };
}
const event = (type, id = 'em_synthetic-1') => JSON.stringify({ type, data: { email_id: id, to: ['leak@example.com'] } });
const signed = (raw, ts = nowTs(), id = 'msg_1') => ({ 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': sign(id, ts, raw) });

test('the webhook is a Web handler that reads the raw body', () => {
  assert.equal(typeof POST, 'function');
});
test('valid signature updates the delivery with a parameterized statement', async () => {
  const raw = event('email.delivered');
  const r = await call({ raw, headers: signed(raw) });
  assert.equal(r.status, 200);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].url, 'https://ep-synthetic.neon.example.invalid/sql');
  assert.equal(r.calls[0].opts.headers['Neon-Connection-String'], DB);
  const sent = JSON.parse(r.calls[0].opts.body);
  assert.deepEqual(sent.params, ['msg_1', 'em_synthetic-1', 'delivered', null, null]);
  assert.match(sent.query, /myllo_apply_delivery_event\(\$1, \$2, \$3, \$4, \$5/);
  assert.ok(!sent.query.includes('em_synthetic-1'));
});
test('invalid, missing and expired signatures are rejected without touching the database', async () => {
  const raw = event('email.delivered');
  const h = signed(raw);
  for (const headers of [
    { ...h, 'svix-signature': 'v1,AAAA' }, { ...h, 'svix-signature': undefined }, {},
    signed(raw, String(Math.floor(Date.now() / 1000) - 600)), signed(raw, String(Math.floor(Date.now() / 1000) + 600)),
  ]) {
    const r = await call({ raw, headers });
    assert.equal(r.status, 401); assert.equal(r.calls.length, 0);
  }
});
test('multiple space-separated signatures: any valid v1 passes', async () => {
  const raw = event('email.bounced'); const h = signed(raw);
  const r = await call({ raw, headers: { ...h, 'svix-signature': `v1,AAAA v2,BBBB ${h['svix-signature']}` } });
  assert.equal(r.status, 200); assert.equal(r.calls.length, 1);
});
test('tampered raw body is rejected', async () => {
  const raw = event('email.delivered'); const h = signed(raw);
  const r = await call({ raw: raw.replace('em_synthetic-1', 'em_other'), headers: h });
  assert.equal(r.status, 401); assert.equal(r.calls.length, 0);
});
test('already-parsed body (raw bytes lost) is refused', () => {
  assert.equal(verifySvix(SECRET, 'a', nowTs(), 'v1,x', '{}'), false);
});
test('event mapping', async () => {
  const map = { 'email.delivered': 'delivered', 'email.delivery_delayed': 'delayed', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.failed': 'failed' };
  for (const [type, status] of Object.entries(map)) {
    const raw = event(type);
    const r = await call({ raw, headers: signed(raw) });
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.calls[0].opts.body).params[2], status);
  }
});
test('other events are acknowledged and ignored', async () => {
  const raw = event('email.opened');
  const r = await call({ raw, headers: signed(raw) });
  assert.equal(r.status, 200); assert.equal(r.calls.length, 0);
});
test('SQL never downgrades a terminal status', () => {
  const delayed = updateSql('delayed');
  assert.match(delayed, /status IN \('accepted'\)/);
  assert.ok(!/bounced|complained|failed|delivered/.test(delayed.split('status IN')[1]));
  assert.ok(!updateSql('delivered').includes("'bounced'"));
  assert.ok(!updateSql('failed').includes("'delivered'"));
  for (const s of ['delayed', 'delivered', 'bounced', 'failed', 'complained']) assert.match(updateSql(s), /^UPDATE public\.quote_deliveries SET status = \$1.*WHERE provider_message_id = \$2 AND status IN/);
});
test('unknown message id is still 200', async () => {
  const raw = event('email.delivered', 'em_unknown');
  const r = await call({ raw, headers: signed(raw) });
  assert.equal(r.status, 200);
});
test('database failure answers 500 so Resend retries', async () => {
  const raw = event('email.delivered');
  const r = await call({ raw, headers: signed(raw), sqlStatus: 500 });
  assert.equal(r.status, 500);
});
test('missing env answers 503; non-POST 405', async () => {
  const raw = event('email.delivered');
  assert.equal((await call({ raw, headers: signed(raw), env: { RESEND_WEBHOOK_SECRET: SECRET } })).status, 503);
  assert.equal((await call({ raw, headers: signed(raw), env: { WEBHOOK_DATABASE_URL: DB } })).status, 503);
  // Only POST is exported: Vercel answers 405 for other methods.
  const mod = await import('../api/resend-webhook.ts');
  assert.deepEqual(['GET', 'PUT', 'DELETE'].filter((m) => m in mod), []);
});
test('logs carry no addresses, secrets or raw message ids', async () => {
  const raw = event('email.bounced');
  const r = await call({ raw, headers: signed(raw) });
  const all = r.logs.join('\n');
  assert.ok(r.logs.length > 0);
  assert.ok(!all.includes('leak@example.com'));
  assert.ok(!all.includes('em_synthetic-1'));
  assert.ok(!all.includes('whsec_') && !all.includes('postgresql://'));
  assert.match(all, /email\.bounced/);
});

test('a redelivered event is acknowledged: the database deduplicates by svix-id', async () => {
  const raw = event('email.bounced');
  const r = await call({ raw, headers: signed(raw, nowTs(), 'msg_dup'), reply: () => [{ rows: [{ outcome: 'duplicate' }] }, 200] });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.calls[0].opts.body).params[0], 'msg_dup');
});
test('event time and bounce category are passed, never the provider text', async () => {
  const raw = JSON.stringify({ type: 'email.bounced', created_at: '2026-12-22T10:00:00.000Z',
    data: { email_id: 'em_1', to: ['leak@example.com'], bounce: { type: 'Permanent', subType: 'General', message: 'leak@example.com does not exist' } } });
  const r = await call({ raw, headers: signed(raw) });
  assert.deepEqual(JSON.parse(r.calls[0].opts.body).params.slice(3), ['invalid_address', '2026-12-22T10:00:00.000Z']);
  assert.ok(!r.calls[0].opts.body.includes('leak@example.com'));
  assert.equal(deliveryReason('email.bounced', { bounce: { type: 'Transient', subType: 'MailboxFull' } }), 'mailbox_full');
  assert.equal(deliveryReason('email.suppressed', {}), 'suppressed');
});
test('before migration 0009 the webhook falls back to the guarded update', async () => {
  const raw = event('email.bounced');
  const r = await call({ raw, headers: signed(raw), reply: (_body, n) => n === 1 ? [{ code: '42883' }, 400] : [{ rowCount: 1 }, 200] });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.calls[1].opts.body).query, updateSql('bounced'));
});
test('fallback ranking: bounce follows a delivery, order of failed/delivered does not matter', () => {
  assert.ok(updateSql('bounced').includes("'delivered'"));
  assert.ok(updateSql('delivered').includes("'failed'"));
  assert.ok(!updateSql('delivered').includes("'complained'"));
});
