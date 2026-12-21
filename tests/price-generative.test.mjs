import assert from 'node:assert/strict';
import test from 'node:test';
import { QuoteType, SurfaceType } from '../types.ts';
import { discountError, priced, requiresPricingReview, roomLines, roomTotals, totals, workLine } from '../src/domain/quote.ts';

const DEFAULT_SEED = 0x85127;
const CASES = 1800;
const BILLINGS = ['fixed', 'per_hour', 'per_sqm'];
const SURFACES = [SurfaceType.WALLS, SurfaceType.CEILING, SurfaceType.ALL];
const QUOTE_TYPES = [QuoteType.GENERICA, QuoteType.ESTERNI, QuoteType.INTERNI];
const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);

// Independent decimal-rational oracle: no production helpers, binary-float
// multiplication, Math.round, EPSILON adjustment or shared cents function.
// Every product is rounded half away from zero in integer cents, then summed.
function decimal(value) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  assert.ok(match, `Invalid decimal fixture: ${value}`);
  const [, sign, whole, fraction = '', exponent = '0'] = match;
  const scale = fraction.length - Number(exponent);
  let numerator = BigInt(whole + fraction) * (sign ? -1n : 1n);
  if (scale < 0) numerator *= 10n ** BigInt(-scale);
  return [numerator, 10n ** BigInt(Math.max(0, scale))];
}

function plus([a, b], [c, d]) { return [a * d + c * b, b * d]; }
function multiply([a, b], [c, d]) { return [a * c, b * d]; }
function nearestCents([numerator, denominator]) {
  const scaled = numerator * 100n;
  const magnitude = scaled < 0n ? -scaled : scaled;
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  return scaled < 0n ? -rounded : rounded;
}
function finitePrice(value) { return decimal(Number.isFinite(value) ? value : 0); }
function units(value) {
  return decimal(value === undefined ? 1 : Number.isFinite(value) && value >= 0 ? value : 0);
}
function rowCents(price, count) { return nearestCents(multiply(finitePrice(price), count)); }

function oracleWork(item) { return rowCents(item.price, units(item.qty)); }
function oracleExtra(room, extra) {
  if (extra.type !== 'per_sqm') return rowCents(extra.price, units(extra.quantity));
  let count;
  switch (extra.appliedSurface) {
    case 'walls': count = decimal(room.areaWalls); break;
    case 'ceiling': count = decimal(room.areaCeiling); break;
    case 'custom': count = decimal(Number.isFinite(extra.manualArea) && extra.manualArea > 0 ? extra.manualArea : 0); break;
    default: count = plus(decimal(room.areaWalls), decimal(room.areaCeiling));
  }
  return rowCents(extra.price, count);
}
function oracleRoom(room) {
  // Fixtures contain at most one built-in painting item.
  const paint = room.extras.find(extra => extra.name === 'Tinteggiatura');
  const extras = room.extras.filter(extra => extra !== paint).map(extra => oracleExtra(room, extra));
  const painting = [];
  if (paint) {
    if (paint.type !== 'per_sqm') painting.push(rowCents(paint.price, units(paint.quantity)));
    else {
      const wallRate = Number.isFinite(room.paintCostPerSqm) ? room.paintCostPerSqm : paint.price;
      if (room.surfaceType === SurfaceType.ALL && room.priceMode === 'split') {
        if (room.areaWalls > 0) painting.push(rowCents(wallRate, decimal(room.areaWalls)));
        if (room.areaCeiling > 0) {
          const ceilingRate = Number.isFinite(room.ceilingPaintCost) ? room.ceilingPaintCost : wallRate;
          painting.push(rowCents(ceilingRate, decimal(room.areaCeiling)));
        }
      } else painting.push(rowCents(wallRate, decimal(room.totalArea)));
    }
  }
  const baseCents = painting.reduce((sum, line) => sum + line, 0n);
  const extrasCents = extras.reduce((sum, line) => sum + line, 0n);
  const legacyCents = painting.length + extras.length === 0 ? nearestCents(finitePrice(room.roomTotalCost)) : 0n;
  return { painting, extras, baseCents, extrasCents, legacyCents, totalCents: baseCents + extrasCents + legacyCents };
}
function oracleSubtotal(quote) {
  return quote.type === QuoteType.INTERNI
    ? quote.rooms.reduce((sum, room) => sum + oracleRoom(room).totalCents, 0n)
    : (quote.workItems ?? []).reduce((sum, line) => sum + oracleWork(line), 0n);
}
function oracleDiscount(raw, subtotal) {
  let rounded = 0n;
  let invalid = false;
  if (raw !== undefined) {
    if (!Number.isFinite(raw)) invalid = true;
    else {
      const [numerator, denominator] = decimal(raw);
      // Reject any negative raw value; discard values outside the safe-cent
      // representation rather than interpreting them as a valid amount.
      if (numerator < 0n || numerator * 100n > MAX_SAFE_CENTS * denominator) invalid = true;
      else {
        rounded = nearestCents([numerator, denominator]);
        if (rounded > subtotal) invalid = true;
      }
    }
  }
  const effective = rounded > subtotal ? subtotal : rounded;
  return { effective, invalid };
}
const euro = cents => Number(cents) / 100;

function rng(seed) {
  let state = seed >>> 0;
  return max => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 0x100000000 * max);
  };
}
const choice = (random, values) => values[random(values.length)];

// Bounded mill-units deliberately exercise ties, zero, different rates and
// three decimal digits. The invalid fixtures cover quantities, prices,
// custom areas and discounts without asserting a new policy for negative rates.
function price(random) {
  return random(5) === 0
    ? choice(random, [0, 0.005, 1.005, 2.675, 100, Infinity, NaN])
    : random(400001) / 1000;
}
function quantity(random) {
  return random(4) === 0
    ? choice(random, [undefined, 0, -0.5, 0.125, 1.625, Infinity, NaN])
    : random(10001) / 1000;
}
function makeWork(random, index) {
  return {
    id: `work-${index}`, name: `Voce sintetica ${index}`,
    billing: choice(random, BILLINGS), price: price(random), qty: quantity(random),
    subtotal: 9999, // saved display data must not replace the oracle sum
  };
}
function makeRoom(random, index) {
  const surfaceType = choice(random, SURFACES);
  const wallMillis = surfaceType === SurfaceType.CEILING ? 0 : random(20001);
  const ceilingMillis = surfaceType === SurfaceType.WALLS ? 0 : random(15001);
  const extras = Array.from({ length: random(5) }, (_, extraIndex) => ({
    id: `extra-${index}-${extraIndex}`, name: `Supplemento ${extraIndex}`,
    type: choice(random, BILLINGS), price: price(random), quantity: quantity(random),
    appliedSurface: choice(random, [undefined, 'all', 'walls', 'ceiling', 'custom']),
    manualArea: quantity(random),
  }));
  if (random(4) !== 0) extras.splice(random(extras.length + 1), 0, {
    id: `paint-${index}`, name: 'Tinteggiatura', type: choice(random, BILLINGS),
    price: price(random), quantity: quantity(random),
  });
  return {
    id: `room-${index}`, name: `Stanza sintetica ${index}`,
    surfaceType, priceMode: choice(random, ['unified', 'split']),
    paintType: 'Sintetico', paintCostPerSqm: price(random),
    ceilingPaintCost: random(3) === 0 ? undefined : price(random),
    areaWalls: wallMillis / 1000, areaCeiling: ceilingMillis / 1000,
    totalArea: (wallMillis + ceilingMillis) / 1000,
    dimensions: { length: 1, width: 1, height: 1 },
    extras, roomTotalCost: random(100001) / 1000,
  };
}
function makeQuote(random, index) {
  const type = QUOTE_TYPES[index % QUOTE_TYPES.length];
  const quote = {
    id: `synthetic-${index}`, date: '01/01/2026', type,
    rooms: type === QuoteType.INTERNI ? Array.from({ length: random(5) }, (_, i) => makeRoom(random, i)) : [],
    workItems: type === QuoteType.INTERNI ? [] : Array.from({ length: random(8) }, (_, i) => makeWork(random, i)),
    totalCost: random(100000) / 100,
  };
  const subtotalCents = Number(oracleSubtotal(quote));
  const discounts = [
    0, subtotalCents / 100, random(subtotalCents + 1) / 100,
    subtotalCents / 200, subtotalCents / 100 + 0.01, -0.001, -10,
    Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER,
    undefined, subtotalCents ? 0.005 : 0,
  ];
  quote.discount = discounts[index % discounts.length];
  return quote;
}

const production = { totals, discountError, priced, requiresPricingReview, roomLines, roomTotals, workLine };

function verifyQuote(quote, implementation = production) {
  const before = structuredClone(quote);
  const subtotal = oracleSubtotal(quote);
  const discount = oracleDiscount(quote.discount, subtotal);
  const expected = {
    subtotal: euro(subtotal), discount: euro(discount.effective),
    totalCost: euro(subtotal - discount.effective),
  };

  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms) {
      const wanted = oracleRoom(room);
      const actual = implementation.roomLines(room);
      assert.deepEqual(actual.paintLines.map(line => line.amountCents), wanted.painting.map(Number), 'rounded painting lines');
      assert.deepEqual(actual.extraLines.map(line => line.amountCents), wanted.extras.map(Number), 'rounded extra lines');
      assert.deepEqual(implementation.roomTotals(room), {
        baseCents: Number(wanted.baseCents), extrasCents: Number(wanted.extrasCents),
        legacyCents: Number(wanted.legacyCents), totalCents: Number(wanted.totalCents),
      }, 'sum of room lines');
    }
  } else {
    for (const line of quote.workItems ?? []) {
      assert.equal(implementation.workLine(line).amountCents, Number(oracleWork(line)), 'rounded work line');
    }
  }

  const actual = implementation.totals(quote);
  assert.deepEqual(actual, expected, 'totals vs independent cent oracle');
  assert.ok(actual.discount >= 0 && actual.discount <= actual.subtotal, 'discount outside subtotal');
  assert.ok(actual.totalCost >= 0 && actual.totalCost <= actual.subtotal, 'final total outside subtotal');
  assert.equal(implementation.discountError(quote) !== null, discount.invalid, 'discount range validation');

  const reversed = {
    ...quote,
    workItems: [...(quote.workItems ?? [])].reverse(),
    rooms: [...quote.rooms].reverse().map(room => ({ ...room, extras: [...room.extras].reverse() })),
  };
  assert.deepEqual(implementation.totals(reversed), expected, 'permutation of rooms, extras and work lines');

  const repriced = implementation.priced(quote);
  assert.equal(repriced.totalCost, expected.totalCost, 'persisted calculated total');
  assert.equal(repriced.discount, discount.invalid ? quote.discount : expected.discount, 'invalid stored discount preservation / cent normalization');
  assert.deepEqual(implementation.priced(repriced), repriced, 'recalculation idempotence');
  assert.deepEqual(implementation.totals(repriced), expected, 'totals after recalculation');
  assert.equal(implementation.requiresPricingReview(repriced), discount.invalid, 'review after recalculation');
  assert.deepEqual(quote, before, 'calculation must not mutate historic input');
}

function without(items, index) { return items.filter((_, i) => i !== index); }
function* deletionCandidates(quote) {
  for (let i = 0; i < (quote.workItems?.length ?? 0); i++) yield { ...quote, workItems: without(quote.workItems, i) };
  for (let i = 0; i < quote.rooms.length; i++) {
    yield { ...quote, rooms: without(quote.rooms, i) };
    for (let j = 0; j < quote.rooms[i].extras.length; j++) {
      yield {
        ...quote,
        rooms: quote.rooms.map((room, k) => k === i ? { ...room, extras: without(room.extras, j) } : room),
      };
    }
  }
}
function failure(quote, implementation) {
  try { verifyQuote(quote, implementation); return null; }
  catch (error) { return error; }
}
function minimalFailingCase(quote, implementation) {
  // Deterministic greedy reduction to a 1-minimal counterexample with respect
  // to deleting rows/rooms/extras; do not claim global numeric minimization.
  // Keep the original assertion failure, so an unrelated failure cannot shrink it.
  const original = failure(quote, implementation);
  const assertion = error => error?.message?.split('\n')[0];
  let reduced = quote;
  for (;;) {
    const next = [...deletionCandidates(reduced)].find(candidate => assertion(failure(candidate, implementation)) === assertion(original));
    if (!next) return reduced;
    reduced = next;
  }
}
function diagnostic(quote) {
  return JSON.stringify(quote, (_, value) => value === undefined ? '<undefined>' :
    typeof value === 'number' && !Number.isFinite(value) ? String(value) : value);
}

test('seeded monetary properties match independent rational oracle (1800 synthetic combinations)', t => {
  const seed = process.env.MYLLO_PRICE_SEED === undefined ? DEFAULT_SEED : Number(process.env.MYLLO_PRICE_SEED);
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'MYLLO_PRICE_SEED must be a uint32');
  t.diagnostic(`seed=${seed} (0x${seed.toString(16)}), combinations=${CASES}`);
  const random = rng(seed);
  const byType = new Map(QUOTE_TYPES.map(type => [type, 0]));
  const validity = { valid: 0, invalid: 0 };
  for (let index = 0; index < CASES; index++) {
    const quote = makeQuote(random, index);
    byType.set(quote.type, byType.get(quote.type) + 1);
    validity[oracleDiscount(quote.discount, oracleSubtotal(quote)).invalid ? 'invalid' : 'valid']++;
    try { verifyQuote(quote); }
    catch (error) {
      const reduced = minimalFailingCase(quote, production);
      assert.fail(`seed=${seed}, case=${index}; deletion-minimal counterexample=${diagnostic(reduced)}\n${error.stack}`);
    }
  }
  assert.deepEqual([...byType.values()], [600, 600, 600]);
  assert.ok(validity.valid > 500 && validity.invalid > 500);
  t.diagnostic(`coverage types=${JSON.stringify(Object.fromEntries(byType))}, discounts=${JSON.stringify(validity)}`);
});

test('the property oracle detects the previous over-subtotal discount regression and shrinks it', () => {
  // The old calculation exposed the entire excessive discount in totals, then
  // clipped only the final amount to zero. Inject that exact behavior into the
  // verifier; no production code is changed, and the same oracle must reject it.
  const legacy = {
    ...production,
    totals(quote) {
      const subtotal = euro(oracleSubtotal(quote));
      const discount = quote.discount;
      return { subtotal, discount, totalCost: Math.max(0, subtotal - discount) };
    },
  };
  const quote = {
    id: 'legacy-regression', type: QuoteType.GENERICA, rooms: [], totalCost: 0, discount: 110,
    workItems: [
      { id: 'w1', name: 'Voce sintetica', price: 100, qty: 1, billing: 'fixed' },
      { id: 'w2', name: 'Voce gratuita', price: 0, qty: 1, billing: 'per_hour' },
    ],
  };
  verifyQuote(quote); // fixed production behavior passes the same oracle
  assert.match(failure(quote, legacy)?.message ?? '', /totals vs independent cent oracle/);
  const reduced = minimalFailingCase(quote, legacy);
  assert.ok(reduced.workItems.length < quote.workItems.length);
  assert.ok(failure(reduced, legacy));
  assert.ok([...deletionCandidates(reduced)].every(candidate => !failure(candidate, legacy)));
});

// ---------------------------------------------------------------------------
// #59 prices and VAT: independent oracle for discount %, «arrotonda a», VAT once on the
// imponibile, deposit and balance. Exact rationals only (BigInt), no production helper.
// ---------------------------------------------------------------------------
import { quotePricing } from '../src/domain/quote.ts';
import { computePricing, pricingErrors } from '../src/domain/pricing.ts';
import { recomputeStoredQuote } from '../api/_lib/quoteTotals.ts';

function pctOf(amountCents, pct) {
  // round_half_up(amount × pct / 100), half away from zero.
  return nearestCents(multiply([amountCents, 100n], [decimal(pct)[0], decimal(pct)[1] * 100n]));
}
function oraclePricing(subtotal, pricing) {
  let discount = 0n;
  if (pricing.discount?.kind === 'percent') discount = pctOf(subtotal, pricing.discount.pct);
  if (pricing.discount?.kind === 'amount') discount = BigInt(pricing.discount.cents);
  if (discount > subtotal) discount = subtotal;
  const afterDiscount = subtotal - discount;
  const net = pricing.roundTo !== undefined && BigInt(pricing.roundTo) < afterDiscount ? BigInt(pricing.roundTo) : afterDiscount;
  const vat = pricing.vat.mode === 'rate' ? pctOf(net, pricing.vat.ratePct) : 0n;
  const gross = net + vat;
  let deposit = null;
  if (pricing.payment?.depositCents !== undefined) deposit = BigInt(pricing.payment.depositCents) > gross ? gross : BigInt(pricing.payment.depositCents);
  else if (pricing.payment?.depositPct !== undefined) deposit = pctOf(gross, pricing.payment.depositPct);
  return { discount, net, vat, gross, deposit, balance: deposit === null ? null : gross - deposit };
}
function randomPricing(random) {
  const vat = choice(random, [
    { mode: 'rate', ratePct: 22 }, { mode: 'rate', ratePct: 10 }, { mode: 'rate', ratePct: 4 },
    { mode: 'rate', ratePct: random(10000) / 100 + 0.01 }, { mode: 'esclusa' }, { mode: 'forfettario' },
  ]);
  const pricing = { vat };
  const d = random(4);
  if (d === 1) pricing.discount = { kind: 'percent', pct: random(100001) / 1000 };
  if (d === 2) pricing.discount = { kind: 'amount', cents: random(50001) };
  if (random(3) === 0) pricing.roundTo = random(400001);
  const p = random(4);
  if (p === 1) pricing.payment = { depositPct: choice(random, [30, 33.33, 50, 0, 100, random(10001) / 100]) };
  if (p === 2) pricing.payment = { depositCents: random(500001) };
  if (random(2)) pricing.validityDays = 1 + random(365);
  return pricing;
}

test('prices and VAT: acconto + saldo = totale to the cent and every step matches the oracle (3000 cases)', () => {
  const random = rng(DEFAULT_SEED ^ 0x59);
  const modes = new Map();
  for (let i = 0; i < 3000; i++) {
    const items = Array.from({ length: 1 + random(6) }, (_, n) => ({
      id: `w${n}`, name: `Voce ${n}`, price: random(400001) / 1000, qty: random(20001) / 1000,
      billing: choice(random, ['fixed', 'per_hour', 'per_sqm', 'per_m', 'per_piece']), ...(random(5) === 0 ? { optional: true } : {}),
    }));
    const pricing = randomPricing(random);
    const quote = { id: `p${i}`, type: QuoteType.GENERICA, date: '20/12/2026', rooms: [], discount: 0, totalCost: 0, workItems: items, pricing };
    const subtotal = items.filter(item => !item.optional).reduce((sum, item) => sum + oracleWork(item), 0n);
    const optional = items.filter(item => item.optional).reduce((sum, item) => sum + oracleWork(item), 0n);
    const expected = oraclePricing(subtotal, pricing);
    const b = quotePricing(quote);
    const where = JSON.stringify({ i, pricing, subtotal: String(subtotal) });
    assert.equal(BigInt(b.subtotalCents), subtotal, where);
    assert.equal(BigInt(b.optionalCents), optional, where);
    assert.equal(BigInt(b.discountCents), expected.discount, where);
    assert.equal(BigInt(b.netCents), expected.net, where);
    assert.equal(BigInt(b.vatCents ?? 0), expected.vat, where);
    assert.equal(BigInt(b.grossCents), expected.gross, where);
    assert.equal(b.subtotalCents - b.discountCents + b.roundingCents, b.netCents, where);
    if (expected.deposit === null) assert.equal(b.depositCents, null, where);
    else {
      assert.equal(BigInt(b.depositCents), expected.deposit, where);
      assert.equal(b.depositCents + b.balanceCents, b.grossCents, `acconto + saldo = totale ${where}`);
      assert.ok(b.balanceCents >= 0, where);
    }
    for (const value of [b.subtotalCents, b.discountCents, b.netCents, b.grossCents]) assert.ok(Number.isSafeInteger(value) && value >= 0, where);
    // Same total on the server, from the stored JSON (only when finalizable).
    if (Object.keys(pricingErrors({ subtotalCents: b.subtotalCents, pricing, date: quote.date })).length === 0) {
      const server = recomputeStoredQuote(JSON.parse(JSON.stringify({ ...quote, schemaVersion: 2 })));
      assert.equal(server.ok, true, `${where} ${server.reason}`);
      assert.equal(server.totals.totalCents, b.grossCents, where);
      assert.equal(server.totals.vatCents, b.vatCents ?? 0, where);
      assert.equal(server.totals.depositCents, b.depositCents, where);
    }
    modes.set(pricing.vat.mode, (modes.get(pricing.vat.mode) ?? 0) + 1);
  }
  for (const mode of ['rate', 'esclusa', 'forfettario']) assert.ok((modes.get(mode) ?? 0) > 200, mode);
});

test('VAT is computed once on the imponibile, not row by row', () => {
  // Seven rows of 0,02 €: per row 7 × round(0,0044 €) = 0 €; once on 0,14 €: round(0,0308 €) = 0,03 €.
  const b = computePricing({ subtotalCents: 7 * 2, pricing: { vat: { mode: 'rate', ratePct: 22 } } });
  assert.equal(b.vatCents, 3);
  assert.equal(b.grossCents, 17);
  // Half cent rounds up: 0,25 € × 22% = 0,055 € → 0,06 €.
  assert.equal(computePricing({ subtotalCents: 25, pricing: { vat: { mode: 'rate', ratePct: 22 } } }).vatCents, 6);
});

test('deposit on a total that does not divide evenly: the balance is the remainder', () => {
  const b = computePricing({ subtotalCents: 100_001, pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 33.33 } } });
  assert.equal(b.grossCents, 110_001);
  assert.equal(b.depositCents, 36_663); // 36 663,3333 → 36 663
  assert.equal(b.balanceCents, 73_338);
  assert.equal(b.depositCents + b.balanceCents, b.grossCents);
});
