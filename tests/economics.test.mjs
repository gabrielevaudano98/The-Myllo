import assert from 'node:assert/strict';
import test from 'node:test';
import { QuoteType, SurfaceType } from '../types.ts';
import { discountError, requiresPricingReview, priced, roomLines, roomTotals, totals, workLine } from '../src/domain/quote.ts';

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
  assert.equal(priced(quote).discount, -10);
  assert.ok(discountError(quote));
  assert.deepEqual(totals({ ...quote, discount: 20 }), { subtotal: 3.69, discount: 3.69, totalCost: 0 });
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
  // Recalculation must not silently erase the invalid historical value.
  assert.equal(priced(prior).discount, -10);
  assert.equal(requiresPricingReview(priced(prior)), true);
  assert.equal(prior.totalCost, 110);
  assert.equal(requiresPricingReview(priced({ ...prior, discount: 0 })), false);
});


test('discount accepts zero through subtotal in cents and identifies invalid values', () => {
  const base = { type: QuoteType.GENERICA, workItems: [{ billing: 'fixed', price: 100 }], totalCost: 100 };
  for (const [discount, expected] of [[0, 100], [0.01, 99.99], [99.99, 0.01], [100, 0]]) {
    const quote = { ...base, discount };
    assert.equal(discountError(quote), null);
    assert.deepEqual(totals(quote), { subtotal: 100, discount, totalCost: expected });
    assert.equal(priced(quote).totalCost, expected);
  }
  for (const discount of [-10, -0.001, 110, 100.01, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    const quote = { ...base, discount };
    assert.ok(discountError(quote), String(discount));
    assert.equal(requiresPricingReview(quote), true);
    assert.equal(priced(quote).discount, discount, 'preserve invalid value for correction');
  }
  // Comparisons and rounding concern cents, not binary-float artefacts.
  const near = { ...base, workItems: [{ billing: 'fixed', price: 0.1 + 0.2 }], discount: 0.3 };
  assert.equal(discountError(near), null);
  assert.equal(totals(near).totalCost, 0);
  assert.equal(discountError({ ...base, discount: undefined }), null);
});

test('reducing the subtotal revalidates but retains the original discount', () => {
  const quote = priced({ type: QuoteType.GENERICA, workItems: [
    { billing: 'fixed', price: 70 }, { billing: 'fixed', price: 30 },
  ], discount: 90 });
  assert.equal(discountError(quote), null);
  const reduced = priced({ ...quote, workItems: quote.workItems.slice(0, 1) });
  assert.match(discountError(reduced), /subtotale/i);
  assert.equal(reduced.discount, 90);
  assert.deepEqual(totals(reduced), { subtotal: 70, discount: 70, totalCost: 0 });
  assert.equal(requiresPricingReview(reduced), true);
  assert.equal(discountError({ ...reduced, discount: 70 }), null);
});
