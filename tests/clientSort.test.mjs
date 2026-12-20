import test from 'node:test';
import assert from 'node:assert/strict';
import { matchKey } from '../src/domain/quote.ts';
import { customerMatches } from '../src/domain/customer.ts';
import { sortClients, compareClients, readSort, persistSort, sortPreferenceKey, DEFAULT_SORT } from '../src/domain/clientSort.ts';
import { resetPreferenceMemory, setPreference } from '../src/services/preferences.ts';

const c = (id, name, createdAt) => ({ info: { id, name, createdAt } });
const ids = (list) => list.map(x => x.info.id);

test('matchKey is accent- and case-insensitive', () => {
  assert.equal(matchKey('  Nicolò Èrcole '), 'nicolo ercole');
  assert.equal(matchKey('ZÜRICH'), matchKey('zurich'));
  assert.ok(customerMatches({ name: 'José Álvarez', city: '', phone: '', email: '' }, 'jose alvarez'));
  assert.ok(customerMatches({ name: 'Jose Alvarez', city: '', phone: '', email: '' }, 'JOSÉ'));
});

test('sort tie-breakers are deterministic regardless of input order', () => {
  const list = [c('b', 'Anna', '2025-01-01'), c('a', 'Anna', '2025-01-01'), c('c', 'Anna', '2025-02-01'), c('d', 'Bruno', '2025-01-01')];
  for (const option of ['newest', 'oldest', 'alphabetical', 'alphabetical_reverse']) {
    const forward = ids(sortClients(list, option));
    const backward = ids(sortClients([...list].reverse(), option));
    assert.deepEqual(forward, backward, option);
  }
  assert.deepEqual(ids(sortClients(list, 'alphabetical')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(sortClients(list, 'newest')), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(sortClients(list, 'oldest')), ['a', 'b', 'd', 'c']);
});

test('alphabetical ignores accents and missing createdAt sorts as oldest', () => {
  const list = [c('1', 'Èva', undefined), c('2', 'Eva', '2025-01-01'), c('3', 'Adele', '')];
  assert.equal(ids(sortClients(list, 'alphabetical'))[0], '3');
  assert.deepEqual(ids(sortClients([c('x', 'A', undefined), c('y', 'A', '2025-01-01')], 'newest')), ['y', 'x']);
  assert.equal(compareClients('newest', list[0], list[0]), 0);
  assert.deepEqual(ids(list), ['1', '2', '3']); // input not mutated
});

test('sort preference is persisted per user and validated', () => {
  resetPreferenceMemory();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  assert.equal(readSort('u1'), DEFAULT_SORT);
  persistSort('u1', 'alphabetical');
  assert.equal(readSort('u1'), 'alphabetical');
  assert.equal(readSort('u2'), DEFAULT_SORT);
  setPreference(sortPreferenceKey('u2'), 'garbage');
  assert.equal(readSort('u2'), DEFAULT_SORT);
});
