// «Ricordami di richiamare» (#64): Italian calendar days, DST, «Rimanda», .ics.
import assert from 'node:assert/strict';
import test from 'node:test';
import { daysBetween, expiryLabel, followUpIcs, followUpIn, isDue, isOverdue, snoozeDate } from '../src/domain/followUp.ts';

const at = iso => new Date(iso);

test('«tra 3/7 giorni» across the end of March (clocks forward on 28/3/2027)', () => {
  // 27 March 23:30 in Italy, still +01:00.
  assert.equal(followUpIn(3, at('2027-03-27T22:30:00Z')), '2027-03-30');
  // 28 March 00:30 in Italy.
  assert.equal(followUpIn(3, at('2027-03-27T23:30:00Z')), '2027-03-31');
  // 28 March 23:30 in Italy, now +02:00: 72 hours from the day before would miss by one.
  assert.equal(followUpIn(7, at('2027-03-28T21:30:00Z')), '2027-04-04');
  assert.equal(daysBetween('2027-03-27', '2027-03-30'), 3);
});

test('«tra 3/7 giorni» across the end of October (clocks back on 31/10/2027)', () => {
  assert.equal(followUpIn(3, at('2027-10-30T21:59:00Z')), '2027-11-02');
  assert.equal(followUpIn(3, at('2027-10-30T22:00:00Z')), '2027-11-03');
  assert.equal(followUpIn(7, at('2027-10-31T22:59:00Z')), '2027-11-07');
  assert.equal(followUpIn(7, at('2027-10-31T23:00:00Z')), '2027-11-08');
  assert.equal(daysBetween('2027-10-30', '2027-11-02'), 3);
});

test('due and overdue change at Italian midnight, not UTC', () => {
  const lateEvening = at('2026-06-09T21:59:00Z'); // 23:59 in Italy
  const afterMidnight = at('2026-06-09T22:01:00Z'); // 10 June in Italy
  assert.equal(isDue('2026-06-10', lateEvening), false);
  assert.equal(isDue('2026-06-10', afterMidnight), true);
  assert.equal(isOverdue('2026-06-10', afterMidnight), false);
  assert.equal(isOverdue('2026-06-09', afterMidnight), true);
  assert.equal(isDue(null, afterMidnight), false);
});

test('«Rimanda» counts from today and refuses past or invalid dates', () => {
  const now = at('2026-12-31T10:00:00Z');
  assert.equal(snoozeDate('tomorrow', now), '2027-01-01');
  assert.equal(snoozeDate('3d', now), '2027-01-03');
  assert.equal(snoozeDate('2027-02-10', now), '2027-02-10');
  assert.equal(snoozeDate('2026-12-30', now), null);
  assert.equal(snoozeDate('2027-02-30', now), null);
});

test('expiry labels', () => {
  const now = at('2026-12-22T10:00:00Z');
  assert.deepEqual(['2026-12-22', '2026-12-23', '2026-12-25'].map(d => expiryLabel(d, now)), ['Scade oggi', 'Scade domani', 'Scade tra 3 giorni']);
});

test('.ics: all-day event, escaped, folded, CRLF', () => {
  const ics = followUpIcs({ quoteId: 'q1', on: '2027-03-28', clientName: 'Rossi; Mario, "Caffè"', subject: `Facciata\n${'è'.repeat(80)}` }, at('2027-03-20T10:00:00Z'));
  assert.match(ics, /\r\nDTSTART;VALUE=DATE:20270328\r\nDTEND;VALUE=DATE:20270329\r\n/);
  assert.match(ics, /SUMMARY:Richiama Rossi\\; Mario\\, "Caffè"\r\n/);
  assert.match(ics, /UID:followup-q1-20270328@myllo/);
  assert.match(ics, /DESCRIPTION:Preventivo: Facciata\\n/);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.equal(ics.replace(/\r\n /g, '').includes('è'.repeat(80)), true);
  assert.throws(() => followUpIcs({ quoteId: 'q', on: 'domani', clientName: 'x' }));
});
