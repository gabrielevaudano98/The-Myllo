import test from 'node:test';
import assert from 'node:assert/strict';
import { clientSituation, clientSituations, countByFilter, filterByState, situationText, sortByFollow } from '../src/domain/clientPipeline.ts';
import { archiveRows, NO_FILTERS } from '../src/domain/quoteArchive.ts';

const now = new Date('2026-12-14T10:00:00Z');
const quote = (id, extra = {}) => ({ id, subject: id, date: '01/12/2026', totalCost: 100, type: 'INTERNI', rooms: [], ...extra });
const client = (id, quotes = [], extra = {}) => ({ info: { id, name: id }, quotes, ...extra });
const data = (records = [], partial) => ({ records: new Map(records.map(r => [r.quoteId, r])), ...(partial ? { partial } : {}) });
const sent = (quoteId, extra = {}) => ({ quoteId, status: 'sent', lastSentAt: '2026-12-09T10:00:00Z', ...extra });
const of = (quotes, records) => clientSituation(client('c', quotes), data(records), now);

test('the most urgent quote describes the client', () => {
  const quotes = [quote('draft'), quote('wait'), quote('call'), quote('won')];
  const records = [sent('wait'), sent('call', { followUpOn: '2026-12-14' }), { quoteId: 'won', status: 'accepted', statusChangedAt: '2026-12-05T10:00:00Z' }];
  assert.equal(of(quotes, records).state, 'call');
  assert.equal(of(quotes, records).quote.id, 'call');
  assert.equal(of([quotes[0], quotes[1], quotes[3]], records).state, 'waiting');
  assert.equal(of([quotes[0], quotes[3]], records).state, 'draft');
  assert.equal(of([quotes[3]], records).next, 'Il 5 dic');
});

test('next step in words, on Italian calendar days', () => {
  assert.equal(of([quote('a')], [sent('a', { followUpOn: '2026-12-14' })]).next, 'Richiama oggi');
  assert.equal(of([quote('a')], [sent('a', { followUpOn: '2026-12-12' })]).next, 'Richiamo in ritardo di 2 giorni');
  assert.equal(of([quote('a')], [sent('a', { followUpOn: '2026-12-20' })]).next, 'Richiama il 20 dic');
  assert.equal(of([quote('a')], [sent('a')]).next, 'Inviato 5 giorni fa');
  assert.equal(of([quote('a')], [sent('a', { validUntil: '2026-12-13' })]).next, 'Scaduto il 13 dic');
  assert.equal(of([quote('a')], []).next, 'Bozza da completare');
  assert.equal(of([quote('a')], [{ quoteId: 'a', status: 'rejected', rejectReason: 'price' }]).next, 'Motivo: prezzo');
  // 23:30 UTC is already the next day in Italy.
  const late = new Date('2026-12-13T23:30:00Z');
  assert.equal(clientSituation(client('c', [quote('a')]), data([sent('a', { followUpOn: '2026-12-14' })]), late).next, 'Richiama oggi');
});

test('state and next step read as one sentence', () => {
  const text = (quotes, records) => situationText(of(quotes, records));
  assert.equal(text([quote('a')], [sent('a')]), 'Inviato 5 giorni fa');
  assert.equal(text([quote('a')], [{ quoteId: 'a', status: 'accepted', statusChangedAt: '2026-12-05T10:00:00Z' }]), 'Accettato il 5 dic');
  assert.equal(text([quote('a')], [{ quoteId: 'a', status: 'accepted', statusBy: 'client', statusChangedAt: '2026-12-05T10:00:00Z' }]), 'Accettato dal cliente il 5 dic');
  assert.equal(text([quote('a')], [{ quoteId: 'a', status: 'accepted' }]), 'Accettato');
  assert.equal(text([quote('a')], [{ quoteId: 'a', status: 'rejected', rejectReason: 'price' }]), 'Rifiutato: prezzo');
  assert.equal(text([], []), 'Nessun preventivo');
});

test('nothing is made up without commercial data', () => {
  assert.equal(clientSituation(client('c', [quote('a')]), null, now), null);
  // No server snapshot: a quote without a record is unknown, not a draft.
  assert.equal(clientSituation(client('c', [quote('a')]), data([], true), now), null);
  assert.equal(clientSituation(client('c'), data(), now).state, 'none');
  assert.equal(clientSituation(client('c', [], { unreadableQuotes: [{ id: 'x' }] }), data(), now), null);
});

test('quotes taken off the list are not followed; the amount is the one sent', () => {
  assert.equal(of([quote('a')], [sent('a', { archivedAt: '2026-12-10T00:00:00Z' })]), null);
  assert.deepEqual(of([quote('a')], [sent('a', { totals: { net: 1000, gross: 1220 } })]).amount, { cents: 1220, basis: 'inclusa' });
  assert.deepEqual(of([quote('a')], []).amount, { cents: 10000, basis: 'esclusa' });
});

test('filters, counts and «Da seguire prima»', () => {
  const clients = [client('none'), client('draft', [quote('d')]), client('new-wait', [quote('n')]), client('old-wait', [quote('o')]), client('call', [quote('k')])];
  const map = clientSituations(clients, data([sent('n'), sent('o', { lastSentAt: '2026-11-01T10:00:00Z' }), sent('k', { followUpOn: '2026-12-01' })]), now);
  assert.deepEqual(countByFilter(clients, map), { all: 5, call: 1, waiting: 2, draft: 1, accepted: 0 });
  assert.deepEqual(filterByState(clients, map, 'waiting').map(c => c.info.id), ['new-wait', 'old-wait']);
  assert.deepEqual(sortByFollow(clients, map).map(c => c.info.id), ['call', 'old-wait', 'new-wait', 'draft', 'none']);
});

test('the quote archive filters by state only when states are known', () => {
  const clients = [client('c', [quote('a'), quote('b')])];
  const statusOf = id => id === 'a' ? 'sent' : 'draft';
  const filters = { ...NO_FILTERS, status: 'sent' };
  assert.deepEqual(archiveRows(clients, '', filters, 'newest', now, statusOf).map(r => r.quote.id), ['a']);
  assert.equal(archiveRows(clients, '', filters, 'newest', now).length, 2);
});
