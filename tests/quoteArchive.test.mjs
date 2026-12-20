import test from 'node:test';
import assert from 'node:assert/strict';
import {
  archiveRows, searchRows, filterRows, sortRows, periodStart, quoteDay, displayDate, filterSummary,
  readQuoteSort, persistQuoteSort, quoteSortKey, readView, writeView, resetViews, hasFilters, NO_FILTERS, inlineClientInfo,
} from '../src/domain/quoteArchive.ts';
import { resetPreferenceMemory, setPreference } from '../src/services/preferences.ts';

// Synthetic data only.
const q = (id, date, extra = {}) => ({ id, date, type: 'INTERNI', rooms: [], discount: 0, totalCost: 0, ...extra });
const client = (id, name, quotes, info = {}) => ({ info: { id, name, city: '', phone: '', email: '', ...info }, quotes });
const ids = rows => rows.map(r => r.quote.id);

const clients = [
  client('c1', 'Zeno Bianchi', [q('a', '10/12/2026', { subject: 'Facciata condominio', type: 'ESTERNI', quoteNumber: '2026/12-7', totalCost: 4200 }),
    q('b', '02/01/2026', { subject: 'Cucina', totalCost: 800 })], { city: 'Asti' }),
  client('c2', 'Álvaro Neri', [q('c', '10/12/2026', { subject: 'Ringhiera', type: 'GENERICA', totalCost: 4200, createdAt: '2026-12-10T09:00:00Z' }),
    q('d', '2025-11-30', { subject: 'Camera', totalCost: 120 })], { phone: '+39 011 555 0101' }),
];
const now = new Date(2026, 11, 20, 15, 0);

test('search: client match keeps every quote, otherwise quote number/subject, accent-insensitive', () => {
  assert.deepEqual(ids(searchRows(clients, 'alvaro')), ['c', 'd']);
  assert.deepEqual(ids(searchRows(clients, 'FACCIATA')), ['a']);
  assert.deepEqual(ids(searchRows(clients, '2026/12-7')), ['a']);
  assert.deepEqual(ids(searchRows(clients, '011 555')), ['c', 'd']);
  assert.deepEqual(ids(searchRows(clients, '   ')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(searchRows(clients, 'nessuno')), []);
});

test('type and period filters use the document date', () => {
  assert.deepEqual(ids(filterRows(searchRows(clients, ''), { type: 'ESTERNI', period: 'all' }, now)), ['a']);
  assert.deepEqual(ids(filterRows(searchRows(clients, ''), { type: 'all', period: '30d' }, now)), ['a', 'c']);
  assert.deepEqual(ids(filterRows(searchRows(clients, ''), { type: 'all', period: 'year' }, now)), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterRows(searchRows(clients, ''), { type: 'INTERNI', period: '90d' }, now)), []);
  // 30 days is inclusive of today and the 29 previous days.
  assert.equal(periodStart('30d', now), Date.UTC(2026, 10, 21));
  assert.equal(periodStart('all', now), null);
});

test('sort by real date is stable and mirrors; amount and client keep a newest-first tie-break', () => {
  const rows = searchRows(clients, '');
  assert.deepEqual(ids(sortRows(rows, 'newest')), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(sortRows(rows, 'oldest')), ['d', 'b', 'a', 'c']);
  assert.deepEqual(ids(sortRows([...rows].reverse(), 'newest')), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(sortRows(rows, 'amount')), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(sortRows(rows, 'client')), ['c', 'd', 'a', 'b']);
  assert.deepEqual(ids(archiveRows(clients, '', { type: 'all', period: 'all' }, 'newest', now)), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids(rows), ['a', 'b', 'c', 'd']); // input not mutated
});

test('dates: Italian display, legacy fallback to createdAt, unreadable kept as text', () => {
  assert.equal(displayDate(q('x', '10/12/2026')), '10 dic 2026');
  assert.equal(displayDate(q('x', '2025-11-30')), '30 nov 2025');
  assert.equal(quoteDay(q('x', '', { createdAt: '2026-03-04T22:10:00Z' })), Date.UTC(2026, 2, 4));
  assert.equal(displayDate(q('x', 'ieri')), 'ieri');
  assert.equal(quoteDay(q('x', 'ieri')), 0);
});

test('filter summary and active state', () => {
  assert.equal(filterSummary(NO_FILTERS), '');
  assert.equal(hasFilters(NO_FILTERS), false);
  assert.equal(filterSummary({ type: 'ESTERNI', period: '30d' }), 'Esterni · ultimi 30 giorni');
  assert.equal(hasFilters({ type: 'all', period: 'year' }), true);
});

test('quote sort is persisted per account and validated; view state is session memory', () => {
  resetPreferenceMemory();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  assert.equal(readQuoteSort('u1'), 'newest');
  persistQuoteSort('u1', 'amount');
  assert.equal(readQuoteSort('u1'), 'amount');
  assert.equal(readQuoteSort('u2'), 'newest');
  setPreference(quoteSortKey('u2'), 'bogus');
  assert.equal(readQuoteSort('u2'), 'newest');
  resetViews();
  writeView('u1:quotes', { filters: { type: 'ESTERNI', period: 'all' } });
  writeView('u1:quotes', { scroll: 320 });
  assert.deepEqual(readView('u1:quotes'), { filters: { type: 'ESTERNI', period: 'all' }, scroll: 320 });
  assert.deepEqual(readView('u2:quotes'), {});
});

test('inline client has only the name and a stable id for retries', () => {
  const info = inlineClientInfo('id-1', '  Lia  ');
  assert.equal(info.id, 'id-1');
  assert.equal(info.name, 'Lia');
  assert.equal(info.email, '');
  assert.equal(info.createdAt, '');
});
