// Commercial state of a quote (#52, ADR 0012 §3–4): transition table identical to the SQL one,
// «Scaduto» computed in Europe/Rome across midnight and the 2026 DST changes (29 March, 25 October).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  QUOTE_STATUSES, QUOTE_TRANSITIONS, canTransition, romeDate, addDays, validUntilFrom, isExpired, displayStatus,
  statusView, applyTransition, availableActions, statusLabel, statusTone, isIsoDate, daysAgo,
} from '../src/domain/quoteLifecycle.ts';

const sql = readFileSync(new URL('../database/migrations/0005_revisions_status.sql', import.meta.url), 'utf8');

test('the transition table is the same in SQL and in the domain (same rows, same order)', () => {
  const block = sql.slice(sql.indexOf('-- TRANSITIONS:BEGIN'), sql.indexOf('-- TRANSITIONS:END'));
  const rows = [...block.matchAll(/\('(\w+)',\s*'(\w+)'\)/g)].map(m => [m[1], m[2]]);
  assert.ok(rows.length > 0, 'SQL table found');
  assert.deepEqual(rows, QUOTE_TRANSITIONS.map(row => [...row]));
});

test('full transition matrix (ADR 0012 §3): four states, no draft, no «ready», reopening only by sending', () => {
  const allowed = new Set(['draft>sent', 'sent>sent', 'sent>accepted', 'sent>rejected', 'accepted>sent', 'rejected>sent']);
  assert.deepEqual([...QUOTE_STATUSES], ['draft', 'sent', 'accepted', 'rejected']);
  for (const from of QUOTE_STATUSES) for (const to of QUOTE_STATUSES) {
    assert.equal(canTransition(from, to), allowed.has(`${from}>${to}`), `${from} -> ${to}`);
  }
});

test('romeDate: the Italian calendar day, whatever the device zone, around both DST changes', () => {
  // 29 March 2026: 02:00 CET -> 03:00 CEST (UTC+1 -> UTC+2).
  assert.equal(romeDate('2026-03-28T22:59:59Z'), '2026-03-28');
  assert.equal(romeDate('2026-03-28T23:00:00Z'), '2026-03-29');
  assert.equal(romeDate('2026-03-29T00:59:59Z'), '2026-03-29'); // 01:59:59 CET
  assert.equal(romeDate('2026-03-29T01:00:00Z'), '2026-03-29'); // 03:00:00 CEST
  assert.equal(romeDate('2026-03-29T21:59:59Z'), '2026-03-29');
  assert.equal(romeDate('2026-03-29T22:00:00Z'), '2026-03-30');
  // 25 October 2026: 03:00 CEST -> 02:00 CET.
  assert.equal(romeDate('2026-10-24T21:59:59Z'), '2026-10-24');
  assert.equal(romeDate('2026-10-24T22:00:00Z'), '2026-10-25');
  assert.equal(romeDate('2026-10-25T00:30:00Z'), '2026-10-25'); // 02:30 CEST
  assert.equal(romeDate('2026-10-25T01:30:00Z'), '2026-10-25'); // 02:30 CET, the repeated hour
  assert.equal(romeDate('2026-10-25T22:59:59Z'), '2026-10-25');
  assert.equal(romeDate('2026-10-25T23:00:00Z'), '2026-10-26');
  assert.throws(() => romeDate('not a date'), RangeError);
});

test('Scaduto: sent and validity passed at the end of the Italian day (same instants as the SQL test)', () => {
  const cases = [
    ['2026-03-28', '2026-03-28T22:59:59Z', false], ['2026-03-28', '2026-03-28T23:00:00Z', true],
    ['2026-03-29', '2026-03-29T21:59:59Z', false], ['2026-03-29', '2026-03-29T22:00:00Z', true],
    ['2026-10-24', '2026-10-24T21:59:59Z', false], ['2026-10-24', '2026-10-24T22:00:00Z', true],
    ['2026-10-25', '2026-10-25T22:59:59Z', false], ['2026-10-25', '2026-10-25T23:00:00Z', true],
    ['2026-07-15', '2026-07-15T21:59:59Z', false], ['2026-07-15', '2026-07-15T22:00:00Z', true],
    ['2026-12-31', '2026-12-31T22:59:59Z', false], ['2026-12-31', '2026-12-31T23:00:00Z', true],
  ];
  for (const [validUntil, at, expected] of cases) {
    assert.equal(isExpired('sent', validUntil, new Date(at)), expected, `${validUntil} @ ${at}`);
    assert.equal(displayStatus('sent', validUntil, new Date(at)), expected ? 'expired' : 'sent');
  }
  // Only a sent quote expires; no or invalid date never expires.
  for (const status of ['draft', 'accepted', 'rejected']) assert.equal(isExpired(status, '2020-01-01', new Date('2026-12-21T12:00:00Z')), false);
  assert.equal(isExpired('sent', undefined), false);
  assert.equal(isExpired('sent', '2026-02-30', new Date('2027-01-01T00:00:00Z')), false);
});

test('validity: whole calendar days from the Italian send day, unaffected by DST', () => {
  assert.equal(addDays('2026-03-28', 1), '2026-03-29');
  assert.equal(addDays('2026-10-24', 2), '2026-10-26');
  assert.equal(addDays('2026-12-21', 30), '2027-01-20');
  // Sent at 23:30 in Italy on 28 March (22:30Z): the Italian day is the 28th, not the UTC one.
  assert.equal(validUntilFrom('2026-03-28T22:30:00Z', 1), '2026-03-29');
  // Sent at 00:30 Italian time on 25 October (still 24 October in UTC).
  assert.equal(validUntilFrom('2026-10-24T22:30:00Z', 0), '2026-10-25');
  // Default 30 days; nonsense falls back to the default.
  assert.equal(validUntilFrom('2026-12-21T10:00:00Z'), '2027-01-20');
  assert.equal(validUntilFrom('2026-12-21T10:00:00Z', -3), '2027-01-20');
  assert.equal(isIsoDate('2026-02-29'), false);
  assert.equal(isIsoDate('2028-02-29'), true);
});

test('statusView: absent row = draft, editing a sent quote keeps it sent with «modifiche non inviate»', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  assert.deepEqual(statusView(null, { unsentChanges: true, now }), { status: 'draft', expired: false, unsentChanges: false, archived: false });
  const sent = { quoteId: 'q', status: 'sent', validUntil: '2026-12-20', lastSentAt: '2026-12-16T09:00:00Z', lastSentRevisionNo: 1 };
  const view = statusView(sent, { unsentChanges: true, now });
  assert.equal(view.status, 'sent');
  assert.equal(view.expired, true);
  assert.equal(view.unsentChanges, true);
  assert.equal(view.lastSentRevisionNo, 1);
  assert.equal(statusView({ ...sent, status: 'accepted', statusBy: 'client' }, { now }).byClient, true);
  assert.equal(statusView({ ...sent, archivedAt: '2026-12-20T00:00:00Z' }, { now }).archived, true);
});

test('applyTransition mirrors the server: idempotent repeat, any state to any other, reason only on reject', () => {
  const sent = { quoteId: 'q', status: 'sent', lastSentRevisionId: 'r1' };
  const accepted = applyTransition(sent, 'accept', { actor: 'u1', at: '2026-12-21T10:00:00Z' });
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.statusBy, 'u1');
  assert.equal(applyTransition(accepted, 'accept'), accepted, 'double tap is a no-op');
  for (const from of QUOTE_STATUSES) for (const [action, to] of [['draft', 'draft'], ['send', 'sent'], ['accept', 'accepted'], ['reject', 'rejected']]) {
    assert.equal(applyTransition({ quoteId: 'q', status: from }, action).status, to, `${from} -> ${to}`);
  }
  // By hand «Inviato» counts from now, unless something was really sent before.
  const at = '2026-12-21T12:00:00Z';
  const byHand = applyTransition({ quoteId: 'q', status: 'draft' }, 'send', { at });
  assert.equal(byHand.lastSentAt, at);
  assert.equal(applyTransition(byHand, 'draft').lastSentAt, null);
  assert.equal(applyTransition({ ...sent, status: 'rejected', lastSentAt: 'x', rejectReason: 'price' }, 'send').rejectReason, null);
  assert.equal(applyTransition({ ...sent, status: 'rejected', lastSentAt: 'x' }, 'send').lastSentAt, 'x');
  assert.equal(applyTransition({ ...sent, lastSentAt: 'x' }, 'draft').lastSentAt, 'x');
  assert.equal(applyTransition(sent, 'reject', { reason: 'price' }).rejectReason, 'price');
  assert.equal(applyTransition(sent, 'accept', { reason: 'price' }), null);
  const archived = applyTransition(accepted, 'archive', { at: '2026-12-21T11:00:00Z' });
  assert.equal(archived.status, 'accepted');
  assert.equal(archived.archivedAt, '2026-12-21T11:00:00Z');
  assert.equal(applyTransition(archived, 'unarchive').archivedAt, null);
});

test('labels and actions use the trade vocabulary, never colour alone', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  const base = { expired: false, unsentChanges: false, archived: false };
  assert.equal(statusLabel({ ...base, status: 'draft' }, now), 'Bozza');
  assert.equal(statusLabel({ ...base, status: 'sent', sentAt: '2026-12-16T18:00:00Z' }, now), 'Inviato · 5 giorni fa');
  assert.equal(statusLabel({ ...base, status: 'sent', sentAt: '2026-12-20T23:30:00Z' }, now), 'Inviato · oggi'); // 00:30 on the 21st in Italy
  assert.equal(statusLabel({ ...base, status: 'accepted', byClient: true }, now), 'Accettato dal cliente');
  assert.equal(statusLabel({ ...base, status: 'rejected' }, now), 'Rifiutato');
  assert.equal(statusLabel({ ...base, status: 'sent', expired: true, validUntil: '2027-01-15' }, now), 'Scaduto il 15 gen 2027');
  assert.equal(statusLabel({ ...base, status: 'sent', expired: true, validUntil: '2026-01-15' }, now), 'Scaduto il 15 gen');
  assert.equal(daysAgo('2026-12-20T09:00:00Z', now), 'ieri');
  assert.equal(statusTone({ ...base, status: 'sent', expired: true }), 'attention');
  assert.deepEqual(availableActions({ ...base, status: 'draft' }), ['accept', 'reject', 'send', 'archive']);
  assert.deepEqual(availableActions({ ...base, status: 'sent', expired: true }), ['accept', 'reject', 'draft', 'renew', 'archive']);
  assert.deepEqual(availableActions({ ...base, status: 'accepted', archived: true }), ['reject', 'send', 'draft', 'unarchive']);
});
