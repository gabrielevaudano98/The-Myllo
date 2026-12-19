import assert from 'node:assert/strict';
import test from 'node:test';
import { QuoteType, SurfaceType } from '../types.ts';
import { roomTotals, totals } from '../src/domain/quote.ts';
import { quotePricingIssue, roomPricingIssues, roomRows } from '../src/domain/roomLines.ts';

// Synthetic 40 m² room: 28 m² walls + 12 m² ceiling.
const base = {
  name: 'Sala prova',
  surfaceType: SurfaceType.ALL,
  priceMode: 'unified',
  paintCostPerSqm: 8,
  ceilingPaintCost: 6,
  areaWalls: 28,
  areaCeiling: 12,
  totalArea: 40,
};
const rowShape = ({ kind, surface, unit, qty, price, amountCents }) => ({ kind, surface, unit, qty, price, amountCents });
const sum = rows => rows.reduce((total, row) => total + row.amountCents, 0);

test('#78 hourly painting: 40 m² with 3 h at 25 €/h is one 75 € row in hours', () => {
  const room = { ...base, extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_hour', price: 25, quantity: 3 }] };
  const { rows, issues } = roomRows(room);
  assert.deepEqual(rows.map(rowShape), [{ kind: 'paint', surface: undefined, unit: 'h', qty: 3, price: 25, amountCents: 7500 }]);
  assert.deepEqual(issues, []);
  assert.equal(sum(rows), roomTotals(room).totalCents);
});

test('#78 fixed ("a corpo") painting ignores the room area', () => {
  const room = { ...base, extras: [{ id: 'p', name: 'Tinteggiatura', type: 'fixed', price: 450, quantity: 1 }] };
  const { rows } = roomRows(room);
  assert.deepEqual(rows.map(rowShape), [{ kind: 'paint', surface: undefined, unit: 'un', qty: 1, price: 450, amountCents: 45000 }]);
  assert.equal(sum(rows), roomTotals(room).totalCents);
});

test('#78 per m² painting uses the whole room area at the paint rate', () => {
  const room = { ...base, extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 99 }] };
  const { rows } = roomRows(room);
  assert.deepEqual(rows.map(rowShape), [{ kind: 'paint', surface: undefined, unit: 'mq', qty: 40, price: 8, amountCents: 32000 }]);
});

test('#78 distinct wall and ceiling prices produce two m² rows', () => {
  const room = { ...base, priceMode: 'split', extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 8 }] };
  const { rows } = roomRows(room);
  assert.deepEqual(rows.map(rowShape), [
    { kind: 'paint', surface: 'walls', unit: 'mq', qty: 28, price: 8, amountCents: 22400 },
    { kind: 'paint', surface: 'ceiling', unit: 'mq', qty: 12, price: 6, amountCents: 7200 },
  ]);
});

test('#78 the sum of every row equals the quote subtotal before discount', () => {
  const rooms = [
    { ...base, extras: [
      { id: 'p', name: 'Tinteggiatura', type: 'per_hour', price: 25, quantity: 3 },
      { id: 'r', name: 'Raschiatura', type: 'per_sqm', price: 6, appliedSurface: 'walls' },
      { id: 't', name: 'Trasporto', type: 'fixed', price: 40, quantity: 2 },
    ] },
    { ...base, priceMode: 'split', extras: [
      { id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 8 },
      { id: 'c', name: 'Stuccatura', type: 'per_sqm', price: 10, appliedSurface: 'custom', manualArea: 3 },
    ] },
    { ...base, extras: [], roomTotalCost: 120.5 },
  ];
  const quote = { type: QuoteType.INTERNI, rooms, discount: 50 };
  const rowsTotal = rooms.reduce((total, room) => {
    const { rows, legacyCents } = roomRows(room);
    return total + sum(rows) + legacyCents;
  }, 0);
  assert.equal(rowsTotal, Math.round(totals(quote).subtotal * 100));
  assert.equal(totals(quote).subtotal, 75 + 168 + 80 + 224 + 72 + 30 + 120.5);
});

test('#77 an emptied custom area on 80 m² never charges 800 € and blocks finalisation', () => {
  const room = { ...base, areaWalls: 68, areaCeiling: 12, totalArea: 80, extras: [] };
  for (const manualArea of [undefined, 0, NaN, -1]) {
    const draft = { ...room, extras: [{ id: 'x', name: 'Extra', type: 'per_sqm', price: 10, appliedSurface: 'custom', manualArea }] };
    const { rows, issues, totalCents } = roomRows(draft);
    assert.equal(rows[0].amountCents, 0);
    assert.equal(rows[0].qty, 0);
    assert.notEqual(totalCents, 80000);
    assert.match(rows[0].issue, /superficie maggiore di zero per «Extra»/);
    assert.equal(issues.length, 1);
    assert.match(quotePricingIssue({ type: QuoteType.INTERNI, rooms: [draft] }), /^Sala prova: /);
  }
  const complete = { ...room, extras: [{ id: 'x', name: 'Extra', type: 'per_sqm', price: 10, appliedSurface: 'custom', manualArea: 3 }] };
  const [row] = roomRows(complete).rows;
  assert.deepEqual(rowShape(row), { kind: 'extra', surface: undefined, unit: 'mq', qty: 3, price: 10, amountCents: 3000 });
  assert.equal(row.issue, undefined);
  assert.equal(quotePricingIssue({ type: QuoteType.INTERNI, rooms: [complete] }), null);
  // Reopening the stored room (JSON round trip, as IndexedDB/Neon return it) keeps 30 €.
  const reopened = JSON.parse(JSON.stringify(complete));
  assert.equal(roomRows(reopened).rows[0].amountCents, 3000);
  assert.equal(roomTotals(reopened).totalCents, 3000);
});

test('#78 unsupported or ambiguous historical modes are flagged, not silently priced', () => {
  const legacyModes = [
    { id: 'p', name: 'Tinteggiatura', type: 'a_corpo', price: 300 },
    { id: 'x', name: 'Ripristino', type: undefined, price: 20 },
    { id: 'h', name: 'Assistenza', type: 'per_hour', price: 25, quantity: NaN },
    { id: 'f', name: 'Trasporto', type: 'fixed', price: Infinity },
  ];
  for (const extra of legacyModes) {
    assert.equal(roomPricingIssues({ ...base, extras: [extra] }).length, 1, extra.name);
  }
  // Historical documents are read as-is: no stored value is rewritten.
  const stored = { ...base, extras: [legacyModes[0]] };
  const before = JSON.stringify(stored);
  roomRows(stored);
  assert.equal(JSON.stringify(stored), before);
  // Itemless legacy rooms keep their saved amount and are not blocked.
  assert.deepEqual(roomPricingIssues({ ...base, extras: [], roomTotalCost: 84.5 }), []);
  assert.equal(quotePricingIssue({ type: QuoteType.GENERICA, rooms: [stored] }), null);
});

test('#78 per m² painting with a non-finite room rate and fallback price blocks finalisation', () => {
  const room = { ...base, paintCostPerSqm: Number.NaN, extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: Number.NaN }] };
  assert.equal(roomPricingIssues(room).length, 1);
  assert.match(quotePricingIssue({ type: QuoteType.INTERNI, rooms: [room] }) ?? '', /prezzo valido/);
  const fallback = { ...base, paintCostPerSqm: Number.NaN, extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 7 }] };
  assert.deepEqual(roomPricingIssues(fallback), []);
});
