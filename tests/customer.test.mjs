import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validCustomerName, normalizeCustomerName, phoneMatches, customerMatches } from '../src/domain/customer.ts';

test('short and international names normalize, blank does not', () => {
  for (const name of ['Li', 'D’Angelo', '  Li  ']) assert.equal(validCustomerName(name), true);
  assert.equal(normalizeCustomerName('  Li  '), 'Li');
  assert.equal(validCustomerName('   '), false);
});
test('phone queries ignore punctuation without altering quote matching', () => {
  assert.equal(phoneMatches('+39 (011) 123-4567', '+39 011 1234567'), true);
  assert.equal(phoneMatches('+39 (011) 123-4567', '1234567'), true);
  assert.equal(phoneMatches('+39 011 1234568', '1234567'), false);
  assert.equal(phoneMatches('+39 011 1234567', 'preventivo 123'), false);
  assert.equal(customerMatches({name:'Li', phone:'+39 (011) 123-4567'}, '+39 011 1234567'), true);
});

test('shared phone suffix returns both clients; prefix narrows results', () => {
  const clients = [{name:'A', phone:'+39 (011) 123-4567'}, {name:'B', phone:'+33 01 123-4567'}];
  assert.deepEqual(clients.filter(c => customerMatches(c, '123 4567')).map(c => c.name), ['A', 'B']);
  assert.deepEqual(clients.filter(c => customerMatches(c, '+39 011 1234567')).map(c => c.name), ['A']);
});

import { customerDescriptor, homonymIds } from '../src/domain/customer.ts';
test('homonyms stay distinguishable by city and contact, contact-less ones say so', () => {
  const a = { id: 'a', name: 'Mario Rossi', city: 'Torino', phone: '011 1' };
  const b = { id: 'b', name: ' mario  rossi ', city: 'Milano' };
  const c = { id: 'c', name: 'Luisa' };
  assert.equal(customerDescriptor(a), 'Torino · 011 1');
  assert.equal(customerDescriptor(b), 'Milano · nessun contatto');
  assert.equal(customerDescriptor({ id: 'd', name: 'X', email: 'x@example.invalid' }), 'x@example.invalid');
  assert.deepEqual([...homonymIds([a, b, c])].sort(), ['a', 'b']);
});

import { inferCustomerKind, validCustomerEmail, validCustomerPhone, findCustomerDuplicates } from '../src/domain/customer.ts';

test('customer kind is inferred from legal form or VAT number, never from a plain name', () => {
  assert.equal(inferCustomerKind({ name: 'Rossi Pitture S.r.l.' }), 'company');
  assert.equal(inferCustomerKind({ name: 'Edilizia Bianchi snc' }), 'company');
  assert.equal(inferCustomerKind({ name: 'Mario Rossi', taxId: 'IT01234567890' }), 'company');
  for (const name of ['Maria Rossi', '李', 'D’Angelo', 'Ésempio Demo', 'Sara Sasso']) assert.equal(inferCustomerKind({ name }), 'person');
});

test('email and phone are optional but must be plausible when present', () => {
  for (const ok of ['', '  ', 'a@b.it', 'josé@exämple.com', 'a+b@sub.example.invalid']) assert.equal(validCustomerEmail(ok), true, ok);
  for (const bad of ['nondirizzo', 'a@b', 'a@@b.it', 'a b@c.it', '@c.it']) assert.equal(validCustomerEmail(bad), false, bad);
  for (const ok of ['', '+48 (000) 12-34 interno 9', '333 1234567', '02 1234']) assert.equal(validCustomerPhone(ok), true, ok);
  for (const bad of ['12', 'abc', '+']) assert.equal(validCustomerPhone(bad), false, bad);
});

test('duplicate hints match name, email and phone formats without blocking or self-matching', () => {
  const existing = [
    { id: 'a', name: 'Maria  Rossi', email: 'Maria@Example.invalid', phone: '+39 011 123-4567' },
    { id: 'b', name: 'Altro', phone: '347 000 0000' },
    { id: 'self', name: 'Maria Rossi' },
  ];
  const hits = findCustomerDuplicates(existing, { name: 'maria rossi', email: ' maria@example.invalid ', phone: '011 1234567' }, ['self']);
  assert.deepEqual(hits.map(h => [h.client.id, h.reasons]), [['a', ['name', 'email', 'phone']]]);
  assert.deepEqual(findCustomerDuplicates(existing, { name: 'x', phone: '0039 011 1234567' }).map(h => h.client.id), ['a']);
  assert.deepEqual(findCustomerDuplicates(existing, { name: '', email: '', phone: '123' }), []);
  assert.deepEqual(findCustomerDuplicates([{ id: 'z', name: 'Ésempio Demo' }], { name: 'esempio  demo' }).map(h => h.client.id), ['z']);
  assert.deepEqual(findCustomerDuplicates([], { name: 'Li' }), []);
});
