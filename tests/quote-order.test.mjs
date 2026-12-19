import assert from 'node:assert/strict';
import test from 'node:test';
import { compareQuotesNewest, compareQuotesOldest, creationStamp } from '../src/domain/quote.ts';

const mk = (id, at) => ({ id, ...creationStamp(new Date(at)) });
const ids = (l, f) => [...l].sort(f).map(q => q.id);

test('same-day drafts created in reverse ID order sort by timestamp, stable after reopening', () => {
  const list = [mk('a', '2026-03-10T09:00:00Z'), mk('b', '2026-03-10T10:00:00Z'), mk('c', '2026-03-10T11:00:00Z')];
  const exp = ['c', 'b', 'a'];
  assert.deepEqual(ids(list, compareQuotesNewest), exp);
  assert.deepEqual(ids([...list].reverse(), compareQuotesNewest), exp);
  assert.deepEqual(ids(JSON.parse(JSON.stringify(list)), compareQuotesNewest), exp);
  assert.deepEqual(ids(list, compareQuotesOldest), [...exp].reverse());
});

test('identical timestamps and legacy quotes tie-break by ID without inventing dates', () => {
  const legacy = [{ id: 'x', date: '10/03/2026' }, { id: 'z', date: '10/03/2026' }, { id: 'y', date: '10/03/2026' }];
  const snapshot = JSON.stringify(legacy);
  assert.deepEqual(ids(legacy, compareQuotesNewest), ['z', 'y', 'x']);
  assert.deepEqual(ids(legacy, compareQuotesOldest), ['x', 'y', 'z']);
  assert.equal(JSON.stringify(legacy), snapshot);
  const same = [mk('p', '2026-03-10T09:00:00Z'), mk('q', '2026-03-10T09:00:00Z')];
  assert.deepEqual(ids(same, compareQuotesNewest), ['q', 'p']);
});

test('day boundary at local midnight orders by document day first, legacy before stamped same day', () => {
  const before = { id: 'm', date: '09/03/2026', createdAt: '2026-03-09T23:59:59.999' };
  const after = { id: 'n', date: '10/03/2026', createdAt: '2026-03-10T00:00:00.000' };
  const legacy = { id: 'l', date: '10/03/2026' };
  assert.deepEqual(ids([before, legacy, after], compareQuotesNewest), ['n', 'l', 'm']);
});
