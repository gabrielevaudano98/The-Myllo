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
