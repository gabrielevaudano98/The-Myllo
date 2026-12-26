import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFilterCount, clientCities, clientFilterSummary, filterClients, NO_CLIENT_FILTERS } from '../src/domain/clientFilters.ts';

const now = new Date('2026-12-14T10:00:00Z');
const client = (id, city, quotes = [], extra = {}) => ({ info: { id, city }, quotes: quotes.map(([type, date]) => ({ type, date })), ...extra });
const clients = [
  client('new', 'Torino', [['INTERNI', '01/12/2026'], ['ESTERNI', '10/01/2025']]),
  client('old', ' torino ', [['ESTERNI', '10/05/2026']]),
  client('middle', 'Asti', [['GENERICA', '10/08/2026']]),
  client('none', ''),
  client('unreadable', 'Asti', [], { unreadableQuotes: [{ id: 'x' }] }),
];
const ids = change => filterClients(clients, { ...NO_CLIENT_FILTERS, ...change }, now).map(c => c.info.id);

test('towns are listed once, whatever the capitals and spaces', () => {
  assert.deepEqual(clientCities(clients).map(c => c.label), ['Asti', 'Torino']);
});

test('town, kind of work and last quote narrow the list, together', () => {
  const [asti, torino] = clientCities(clients).map(c => c.value);
  assert.equal(ids({}).length, 5);
  assert.deepEqual(ids({ city: torino }), ['new', 'old']);
  assert.deepEqual(ids({ type: 'ESTERNI' }), ['new', 'old']);
  assert.deepEqual(ids({ last: 'recent' }), ['new']);
  assert.deepEqual(ids({ last: 'old' }), ['old']);
  assert.deepEqual(ids({ last: 'never' }), ['none']);
  assert.deepEqual(ids({ city: asti, type: 'GENERICA' }), ['middle']);
  assert.deepEqual(ids({ city: torino, last: 'never' }), []);
});

test('count and summary say what is on', () => {
  const cities = clientCities(clients);
  const filters = { city: cities[1].value, type: 'INTERNI', last: 'old' };
  assert.equal(activeFilterCount(NO_CLIENT_FILTERS), 0);
  assert.equal(activeFilterCount(filters), 3);
  assert.equal(clientFilterSummary(filters, cities), 'Torino, Interni, ultimo preventivo più di 6 mesi fa');
});
