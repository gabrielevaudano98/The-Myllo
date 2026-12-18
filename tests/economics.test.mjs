import assert from 'node:assert/strict';
import test from 'node:test';
import { QuoteType, SurfaceType } from '../types.ts';
import { requiresPricingReview, priced, roomLines, roomTotals, totals, workLine } from '../src/domain/quote.ts';

test('rounds each work line to cents and never increases the price for a negative discount', () => {
  const quote = {
    type: QuoteType.GENERICA,
    discount: -10,
    workItems: [
      { billing: 'fixed', price: 1.005 },
      { billing: 'per_hour', price: 2.675, qty: 1 },
      { billing: 'per_sqm', price: 10, qty: 0 },
    ],
  };
  assert.deepEqual(totals(quote), { subtotal: 3.69, discount: 0, totalCost: 3.69 });
  assert.equal(priced(quote).discount, 0);
  assert.equal(totals({ ...quote, discount: 20 }).totalCost, 0);
  assert.equal(workLine(quote.workItems[2]).qty, 0);
});

const room = {
  surfaceType: SurfaceType.ALL,
  priceMode: 'split',
  paintCostPerSqm: 4,
  ceilingPaintCost: 5,
  areaWalls: 14.125,
  areaCeiling: 8,
  totalArea: 22.125,
};

test('uses the selected billing unit for paint and preserves zero quantities', () => {
  const hourlyRoom = {
    ...room,
    extras: [
      { name: 'Tinteggiatura', type: 'per_hour', price: 20, quantity: 1.625 },
      { name: 'Trasporto', type: 'fixed', price: 50, quantity: 0 },
    ],
  };
  const { paintLines, extraLines } = roomLines(hourlyRoom);
  assert.deepEqual(paintLines, [{ billing: 'per_hour', price: 20, qty: 1.625, amountCents: 3250 }]);
  assert.deepEqual(extraLines, [{ name: 'Trasporto', billing: 'fixed', price: 50, qty: 0, amountCents: 0 }]);
  assert.equal(totals({ type: QuoteType.INTERNI, rooms: [hourlyRoom], discount: 2 }).totalCost, 30.50);
});

test('breaks down square-metre paint by surface and keeps custom extra area', () => {
  const areaRoom = {
    ...room,
    extras: [
      { name: 'Tinteggiatura', type: 'per_sqm', price: 20 },
      { name: 'Stuccatura', type: 'per_sqm', price: 7, appliedSurface: 'custom', manualArea: 1.25 },
    ],
  };
  assert.deepEqual(roomLines(areaRoom).paintLines.map(line => [line.surface, line.qty, line.amountCents]), [
    ['walls', 14.125, 5650],
    ['ceiling', 8, 4000],
  ]);
  assert.deepEqual(roomTotals(areaRoom), { baseCents: 9650, extrasCents: 875, legacyCents: 0, totalCents: 10525 });
});

test('keeps the saved amount for legacy rooms without itemized data', () => {
  const legacyRoom = { ...room, extras: [], roomTotalCost: 84.50 };
  assert.equal(totals({ type: QuoteType.INTERNI, rooms: [legacyRoom], discount: 10 }).totalCost, 74.50);
  assert.equal(roomTotals(legacyRoom).legacyCents, 8450);
});

test('missing or nonfinite amounts cannot invalidate a quote total', () => {
  const workItems = [
    { billing: 'fixed', price: 2 },
    { billing: 'per_hour', price: 3, qty: Number.NaN },
    { billing: 'per_sqm', price: Infinity, qty: 2 },
  ];
  assert.deepEqual(totals({ type: QuoteType.GENERICA, workItems, discount: Infinity }),
    { subtotal: 2, discount: 0, totalCost: 2 });
});

test('keeps painting preparation separate from the built-in painting service', () => {
  const preparation = { name: 'Preparazione tinteggiatura', type: 'per_sqm', price: 7, appliedSurface: 'custom', manualArea: 2 };
  const paint = { name: 'Tinteggiatura', type: 'fixed', price: 20 };
  const { paintLines, extraLines } = roomLines({ ...room, extras: [preparation, paint] });
  assert.equal(paintLines[0].billing, 'fixed');
  assert.equal(paintLines[0].amountCents, 2000);
  assert.deepEqual(extraLines, [{ name: preparation.name, billing: 'per_sqm', price: 7, qty: 2, amountCents: 1400 }]);
});

test('keeps explicitly zero paint rates instead of using a fallback', () => {
  const free = { ...room, paintCostPerSqm: 0, ceilingPaintCost: 0,
    extras: [{ name: 'Tinteggiatura', type: 'per_sqm', price: 13 }] };
  assert.equal(roomTotals(free).totalCents, 0);
});

test('requires approval for a historical amount that would change', () => {
  const prior = { type: QuoteType.GENERICA, workItems: [{ billing: 'fixed', price: 100 }], discount: -10, totalCost: 110 };
  assert.equal(requiresPricingReview(prior), true);
  assert.equal(requiresPricingReview(priced(prior)), false);
});
