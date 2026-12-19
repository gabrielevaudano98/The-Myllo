import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryChecks, isValidEmail } from '../src/domain/deliveryChecks.ts';

const room = (over = {}) => ({ id: 'r1', name: 'Salotto', extras: [], ...over });
const quote = (over = {}) => ({ id: 'q1', type: 'INTERNI', rooms: [room()], discount: 0, totalCost: 0, date: '', ...over });
const company = { name: 'Acme', email: 'a@acme.test' };
const client = { email: 'c@example.com' };
const run = over => deliveryChecks({ quote: quote(), client, company, ...over });

test('complete document has no problems', () => {
  const r = run({});
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.canDownload && r.canSend);
});

test('empty document is an error and blocks download', () => {
  const r = run({ quote: quote({ rooms: [] }) });
  assert.equal(r.errors[0].id, 'empty');
  assert.equal(r.errors[0].target, 'works');
  assert.equal(r.canDownload, false);
});

test('empty external quote uses work items', () => {
  const r = run({ quote: quote({ type: 'ESTERNI', rooms: [], workItems: [] }) });
  assert.equal(r.errors[0].id, 'empty');
  assert.equal(run({ quote: quote({ type: 'ESTERNI', rooms: [], workItems: [{ id: 'w' }] }) }).errors.length, 0);
});

test('invalid room amount points to the room', () => {
  const r = run({ quote: quote({ rooms: [room({ extras: [{ id: 'e', name: 'Stucco', type: 'fixed', price: NaN, quantity: 1 }] })] }) });
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].target, 'room');
  assert.equal(r.errors[0].roomId, 'r1');
  assert.match(r.errors[0].message, /^Salotto: /);
});

test('invalid discount (text or value) is an error', () => {
  assert.equal(run({ discountTextError: 'Inserisci uno sconto valido in euro (es. 10,50).' }).errors[0].target, 'discount');
  assert.equal(run({ quote: quote({ discount: -5 }) }).errors[0].id, 'discount');
});

test('missing client email is only a warning: download allowed, send not', () => {
  const r = run({ client: { email: '  ' } });
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings[0].target, 'client-email');
  assert.ok(r.canDownload);
  assert.equal(r.canSend, false);
});

test('malformed client email warns and prevents send', () => {
  const r = run({ client: { email: 'mario@' } });
  assert.equal(r.warnings[0].id, 'client-email');
  assert.ok(r.canDownload && !r.canSend);
});

test('incomplete company profile is a warning', () => {
  const r = run({ company: { name: '' } });
  assert.equal(r.warnings.find(w => w.id === 'company-profile')?.target, 'company-profile');
  assert.match(r.warnings[0].message, /nome azienda/);
  assert.ok(r.canDownload);
});

test('errors and warnings are kept separate', () => {
  const r = run({ quote: quote({ rooms: [] }), client: { email: '' }, company: {} });
  assert.equal(r.errors.length, 1);
  assert.equal(r.warnings.length, 2);
});

test('email validation', () => {
  assert.ok(isValidEmail(' a@b.it '));
  for (const bad of ['', 'a@b', 'a b@c.it', '@c.it', undefined]) assert.equal(isValidEmail(bad), false);
});
