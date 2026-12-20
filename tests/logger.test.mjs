import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogger, redact, redactString, REDACTED } from '../src/services/logger.ts';

const capture = (options = {}) => {
  const lines = [];
  return { lines, log: createLogger({ sink: (level, line) => lines.push({ level, ...JSON.parse(line) }), ...options }) };
};

test('strings: emails, phones, tokens and query strings are stripped', () => {
  const out = redactString('mario.rossi@example.invalid chiama +39 333 123 4567 con Bearer abc.def.ghi su https://x.invalid/p?token=zzz');
  assert.ok(!/@|333|abc\.def|zzz/.test(out), out);
  assert.match(out, /Bearer \[redacted\]/);
  assert.ok(!redactString('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl').includes('eyJ'));
  assert.ok(!redactString('A'.repeat(64)).includes('AAAA'));
});
test('fields: personal and quote content keys are redacted regardless of value', () => {
  const out = redact({ email: 'a', clientName: 'Mario', phone: '1', notes: 'x', html: '<p>x</p>', pdfBase64: 'x', authorization: 'x', customer_name: 'x', status: 502, route: 'send-quote' });
  for (const key of ['email', 'clientName', 'phone', 'notes', 'html', 'pdfBase64', 'authorization', 'customer_name']) assert.equal(out[key], REDACTED, key);
  assert.equal(out.status, 502);
  assert.equal(out.route, 'send-quote');
});
test('errors keep name and redacted message but never stack', () => {
  const error = new Error('send failed for mario@example.invalid'); error.code = 'E_X';
  const out = redact({ error });
  assert.deepEqual(out.error, { name: 'Error', message: 'send failed for [redacted]', code: 'E_X' });
  assert.ok(!JSON.stringify(out).includes('stack'));
});
test('cycles and depth are bounded', () => {
  const a = { n: 1 }; a.self = a;
  assert.equal(redact(a).self, '[circular]');
  assert.equal(redact({ l1: { l2: { l3: { l4: { l5: 1 } } } } }).l1.l2.l3.l4, '[truncated]');
});
test('production emits only warn and error; development emits everything', () => {
  const prod = capture({ production: true });
  prod.log.debug('d'); prod.log.info('i'); prod.log.warn('w'); prod.log.error('e');
  assert.deepEqual(prod.lines.map(l => l.level), ['warn', 'error']);
  const dev = capture({ production: false });
  dev.log.debug('d'); dev.log.info('i');
  assert.equal(dev.lines.length, 2);
});
test('child loggers add redacted context and a payload never leaks', () => {
  const { lines, log } = capture({ production: true });
  log.child({ requestId: 'r1', recipient: 'mario@example.invalid' }).error('send_failed', { detail: 'to mario@example.invalid', error: new Error('boom +39 333 1234567') });
  const text = JSON.stringify(lines);
  assert.equal(lines[0].requestId, 'r1');
  assert.ok(!/mario|example\.invalid|333/.test(text), text);
});
test('default sink writes one JSON line to the console', () => {
  const calls = [];
  const original = console.error;
  console.error = (...args) => calls.push(args);
  try { createLogger({ production: true }).error('x', { email: 'a@b.invalid' }); } finally { console.error = original; }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 1);
  assert.ok(!calls[0][0].includes('a@b.invalid'));
});

test('numbered sensitive keys are redacted too', async () => {
  const { redact, REDACTED } = await import('../src/services/logger.ts');
  const out = redact({ address1: 'Via Sintetica 1', phone2: '+39 000 000 0000', count: 3 });
  assert.equal(out.address1, REDACTED);
  assert.equal(out.phone2, REDACTED);
  assert.equal(out.count, 3);
});
