import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SUBJECT, MAX_MATCHES, NEW_QUOTE_TYPES, RECENT_CLIENTS, SUBJECT_MAX, suggestClients } from '../src/domain/newQuote.ts';
import { inlineClientInfo } from '../src/domain/quoteArchive.ts';

const client = (id, name, createdAt, extra = {}, quotes = []) => ({ info: { id, name, createdAt, ...extra }, quotes });
const ids = result => result.matches.map(c => c.info.id);
const clients = [
  client('a', 'Anna', '2025-01-01'),
  client('b', 'Bruno', '2025-02-01', { city: 'Asti', phone: '+39 0141 000000' }),
  client('c', 'Carla', '2025-03-01'),
  client('d', 'Dario', '2024-01-01', {}, [{ date: '10/06/2026' }]),
  client('e', 'Elena', '2025-04-01'),
  client('f', 'Franco', '2023-01-01'),
  client('g', 'Maria Rossi', '2022-01-01'),
  client('h', 'Anna Maria Rossi', '2026-01-01'),
];

test('empty field: the most recent clients, quotes count as activity', () => {
  const result = suggestClients(clients, '  ');
  assert.equal(result.matches.length, RECENT_CLIENTS);
  assert.deepEqual(ids(result), ['d', 'h', 'e', 'c', 'b']);
});

test('typing filters by name, city or phone and puts the exact name first', () => {
  assert.deepEqual(ids(suggestClients(clients, 'asti')), ['b']);
  assert.deepEqual(ids(suggestClients(clients, '0141')), ['b']);
  assert.deepEqual(ids(suggestClients(clients, ' maria  rossi ')).slice(0, 1), ['g']);
  assert.deepEqual(ids(suggestClients(clients, 'MARIA ROSSI')), ['g', 'h']);
  assert.deepEqual(ids(suggestClients(clients, 'nessuno')), []);
});

test('long results are capped and the rest is counted', () => {
  const many = Array.from({ length: MAX_MATCHES + 3 }, (_, i) => client(`m${i}`, `Prova ${i}`, '2025-01-01'));
  const result = suggestClients(many, 'prova');
  assert.equal(result.matches.length, MAX_MATCHES);
  assert.equal(result.more, 3);
});

test('every type has wording and a suggested title within the limit', () => {
  for (const { type, label, line } of NEW_QUOTE_TYPES) {
    assert.ok(label && line);
    assert.ok(DEFAULT_SUBJECT[type].length <= SUBJECT_MAX);
  }
});

test('a client created from the sheet keeps the optional phone', () => {
  assert.equal(inlineClientInfo('x', ' Lia ', ' 333 1234567 ').phone, '333 1234567');
  assert.equal(inlineClientInfo('x', 'Lia').phone, '');
});
