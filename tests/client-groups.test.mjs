import test from 'node:test';
import assert from 'node:assert/strict';
import { firstOfGroups, groupClients, GROUPING_LABELS, GROUPINGS, isGrouping } from '../src/domain/clientGroups.ts';

const client = (id, city, quotes = [], extra = {}) => ({ info: { id, city }, quotes: quotes.map(([type, date]) => ({ type, date })), ...extra });
const clients = [
  client('a', 'Torino', [['ESTERNI', '10/01/2025'], ['INTERNI', '01/12/2026']]),
  client('b', '', []),
  client('c', 'Asti', [['ESTERNI', '20/11/2026']]),
  client('d', ' torino', [['INTERNI', '03/12/2026']]),
  client('e', 'Asti', [], { unreadableQuotes: [{ id: 'x' }] }),
];
const situations = new Map([['a', { state: 'accepted' }], ['c', { state: 'call' }], ['d', { state: 'call' }], ['b', { state: 'none' }]]);
const shape = by => groupClients(clients, by, situations).map(g => [g.label, g.clients.map(c => c.info.id).join('')]);

test('no grouping keeps one list in the same order', () => {
  assert.deepEqual(shape('none'), [['', 'abcde']]);
});

test('every client is in exactly one group, missing data last', () => {
  assert.deepEqual(shape('state'), [['Da richiamare', 'cd'], ['Accettato', 'a'], ['Nessun preventivo', 'b'], ['Situazione non disponibile', 'e']]);
  assert.deepEqual(shape('city'), [['Asti', 'ce'], ['Torino', 'ad'], ['Senza città', 'b']]);
  assert.deepEqual(shape('month'), [['Dicembre 2026', 'ad'], ['Novembre 2026', 'c'], ['Nessun preventivo', 'b'], ['Preventivo non leggibile', 'e']]);
  for (const by of GROUPINGS) assert.equal(shape(by).map(([, ids]) => ids).join('').length, clients.length);
});

test('the kind of work is the one of the latest quote', () => {
  const groups = Object.fromEntries(shape('type'));
  assert.equal(groups.Interni, 'ad');
  assert.equal(groups.Esterni, 'c');
});

test('the page limit runs across groups and keeps their real size', () => {
  const page = firstOfGroups(groupClients(clients, 'city', situations), 3);
  assert.deepEqual(page.map(g => [g.label, g.clients.length, g.total]), [['Asti', 2, 2], ['Torino', 1, 2]]);
});

test('a saved value is checked before use', () => {
  assert.ok(GROUPINGS.every(value => isGrouping(value) && GROUPING_LABELS[value]));
  assert.equal(isGrouping('colore'), false);
  assert.equal(isGrouping(null), false);
});
