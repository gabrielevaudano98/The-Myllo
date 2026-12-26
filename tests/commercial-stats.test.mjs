// Home numbers and «Da fare» (#66, #64): synthetic fixtures, zero data, VAT bases.
import assert from 'node:assert/strict';
import test from 'node:test';
import { commercialQuotes, commercialStats, todoItems, todoRows, upcomingDays } from '../src/domain/commercialStats.ts';

const NOW = new Date('2026-12-22T09:00:00Z');
const quote = (id, totalCost, extra = {}) => ({ id, subject: `Lavoro ${id}`, date: '01/12/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost, ...extra });
const clients = quotes => [{ info: { id: 'c1', name: 'Rota' }, quotes }];
const record = (quoteId, status, extra = {}) => ({ quoteId, status, lastSentAt: '2026-12-15T10:00:00Z', lastSentRevisionId: `r-${quoteId}`, ...extra });
const build = (quotes, records) => commercialQuotes(clients(quotes), new Map(records.map(r => [r.quoteId, r])));

test('zero data: no numbers at all (the screen invites), nothing to do', () => {
  assert.equal(commercialStats(build([], []), NOW), null);
  const drafts = build([quote('a', 100), quote('b', 0)], [record('b', 'draft')]);
  assert.equal(commercialStats(drafts, NOW), null);
  assert.deepEqual(todoItems(drafts, [], NOW), []);
});

test('awaiting, accepted in the last 30 days, to call today', () => {
  const quotes = build([quote('a', 100), quote('b', 250.5), quote('c', 1000), quote('d', 40), quote('e', 9)], [
    record('a', 'sent', { followUpOn: '2026-12-22' }),
    record('b', 'sent', { followUpOn: '2026-12-25', lastSentAt: '2026-12-01T10:00:00Z' }),
    record('c', 'accepted', { statusChangedAt: '2026-11-23T10:00:00Z' }), // 30th day back: counted
    record('d', 'accepted', { statusChangedAt: '2026-11-22T10:00:00Z' }), // 31st: not
    record('e', 'sent', { archivedAt: '2026-12-20T10:00:00Z', followUpOn: '2026-12-01' }),
  ]);
  const stats = commercialStats(quotes, NOW);
  assert.equal(stats.awaiting.quotes.length, 2);
  assert.deepEqual(stats.awaiting.amounts, [{ basis: 'esclusa', cents: 35050 }]);
  assert.equal(stats.awaiting.oldestDays, 21);
  assert.deepEqual(stats.accepted.quotes.map(q => q.quoteId), ['c']);
  assert.deepEqual(stats.accepted.amounts, [{ basis: 'esclusa', cents: 100000 }]);
  assert.deepEqual(stats.callToday.quotes.map(q => q.quoteId), ['a']);
});

test('amounts follow what was sent, and VAT bases are never added together', () => {
  const rate = { pricing: { vat: { mode: 'rate', ratePct: 10 } } };
  const quotes = build([quote('a', 999, rate), quote('b', 200), quote('c', 300, { pricing: { vat: { mode: 'forfettario' } } })], [
    record('a', 'sent', { totals: { net: 10000, gross: 11000 } }),
    record('b', 'sent'),
    record('c', 'sent', { totals: { net: 30000, gross: null } }),
  ]);
  assert.deepEqual(commercialStats(quotes, NOW).awaiting.amounts, [
    { basis: 'esclusa', cents: 20000 }, { basis: 'inclusa', cents: 11000 }, { basis: 'senza', cents: 30000 },
  ]);
});

test('an index-only quote with no sent totals hides the sum instead of understating it', () => {
  const quotes = build([quote('a', 100), quote('b', 50, { __mylloIndexShell: true })], [record('a', 'sent'), record('b', 'sent')]);
  const stats = commercialStats(quotes, NOW);
  assert.equal(stats.awaiting.quotes.length, 2);
  assert.equal(stats.awaiting.amounts, null);
});

test('«Da fare»: late and due follow-ups, expiry within 3 days, undelivered email', () => {
  const quotes = build(['a', 'b', 'c', 'd', 'e', 'f'].map(id => quote(id, 1)), [
    record('a', 'sent', { followUpOn: '2026-12-22' }),
    record('b', 'sent', { followUpOn: '2026-12-20' }),
    record('c', 'sent', { validUntil: '2026-12-25' }),
    record('d', 'sent', { validUntil: '2026-12-26' }), // 4 days: not yet
    record('e', 'sent', { validUntil: '2026-12-21' }), // already expired
    record('f', 'accepted', { followUpOn: '2026-12-01', validUntil: '2026-12-23' }),
  ]);
  const send = (quote_id, status, created_at = '2026-12-10T10:00:00Z') => ({ id: `${quote_id}${created_at}`, quote_id, status, created_at });
  const items = todoItems(quotes, [send('d', 'bounced'), send('e', 'failed'), send('e', 'delivered', '2026-12-11T10:00:00Z'), send('f', 'bounced')], NOW);
  assert.deepEqual(items.map(i => [i.id, i.overdue]), [['follow-up:b', true], ['follow-up:a', false], ['expiring:c', false], ['undelivered:d', false]]);
  assert.equal(items[0].label, 'Richiama Rota · inviato 7 giorni fa · in ritardo di 2 giorni');
  assert.equal(items[2].label, 'Scade tra 3 giorni');
});

test('«Da fare» shows one row per quote, most urgent first, with every reason (#220)', () => {
  const now = new Date('2026-12-14T09:00:00Z');
  const item = (kind, quoteId, dueOn, label, overdue = false) => ({ id: `${kind}:${quoteId}`, kind, quoteId, clientName: quoteId, dueOn, overdue, label });
  const rows = todoRows([
    item('follow-up', 'late', '2026-12-13', 'Richiama late', true),
    item('follow-up', 'today', '2026-12-14', 'Richiama today'),
    item('expiring', 'today', '2026-12-15', 'Scade domani'),
    item('expiring', 'soon', '2026-12-16', 'Scade tra 2 giorni'),
    item('undelivered', 'lost', '2026-12-14', 'Email non consegnata'),
  ], now);
  assert.deepEqual(rows.map(r => [r.quoteId, r.reason, r.followUp, r.overdue]), [
    ['lost', 'Email non arrivata: controlla l’indirizzo', false, false],
    ['late', 'Da richiamare · in ritardo di 1 giorno', true, true],
    ['today', 'Da richiamare oggi · Scade domani', true, false],
    ['soon', 'Scade tra 2 giorni', false, false],
  ]);
  assert.deepEqual(todoRows([], now), []);
});

test('upcoming days: after today only, by date, one row per quote and day, nothing repeated from «Da fare»', () => {
  const quotes = build(['late', 'today', 'soon', 'both', 'far', 'closed'].map(id => quote(id, 100)), [
    record('late', 'sent', { followUpOn: '2026-12-20', validUntil: '2027-01-10' }),
    record('today', 'sent', { followUpOn: '2026-12-22' }),
    record('soon', 'sent', { followUpOn: '2026-12-23', validUntil: '2026-12-25' }), // expiry already in «Da fare»
    record('both', 'sent', { followUpOn: '2026-12-26', validUntil: '2026-12-26' }),
    record('far', 'sent', { followUpOn: '2026-12-23', validUntil: null }),
    record('closed', 'accepted', { followUpOn: '2026-12-23', validUntil: '2026-12-30' }),
  ]);
  assert.deepEqual(upcomingDays(quotes, NOW).map(day => [day.on, day.rows.map(row => [row.quoteId, row.reason, row.followUp])]), [
    ['2026-12-23', [['soon', 'Da richiamare', true], ['far', 'Da richiamare', true]]],
    ['2026-12-26', [['both', 'Da richiamare · Scade il preventivo', true]]],
    ['2027-01-10', [['late', 'Scade il preventivo', false]]],
  ]);
  assert.deepEqual(upcomingDays([], NOW), []);
});
