// #28 residual: authoritative server-side recomputation of stored quote totals.
// The server must reach exactly the total the editor and the PDF show (shared domain), reject
// malformed or hostile stored JSON, and refuse a send when the client-declared total differs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  QUOTE_LIMITS, QUOTE_TOTALS_MESSAGES, recomputeStoredQuote, verifyClientTotal,
} from '../api/_lib/quoteTotals.ts';
import { cents, priced, totals } from '../src/domain/quote.ts';

const room = (extras, patch = {}) => ({
  id: 'r', name: 'Salotto', surfaceType: 'TUTTO', priceMode: 'split', paintType: 'Idropittura', ceilingPaintType: 'Idropittura',
  paintCostPerSqm: 8.4, ceilingPaintCost: 6.15, dimensions: { length: 0, width: 0, height: 0 },
  areaWalls: 31.37, areaCeiling: 12.6, totalArea: 43.97, extras, roomTotalCost: 0, ...patch,
});
const fixtures = {
  INTERNI: { id: 'i', type: 'INTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 10, totalCost: 0, schemaVersion: 1, rooms: [
    room([{ id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 }, { id: 'h', kind: 'custom', name: 'Stuccatura', type: 'per_hour', price: 40, quantity: 1.25 }]),
    room([{ id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 }, { id: 'c', kind: 'custom', name: 'Lampadari', type: 'fixed', price: 45.5, quantity: 3 }], { priceMode: 'unified' }),
  ] },
  ESTERNI: { id: 'e', type: 'ESTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 0, totalCost: 0, externalArea: 83.7, workItems: [
    { id: 'f', name: 'Facciata', price: 12.35, qty: 83.7, billing: 'per_sqm' }, { id: 'p', name: 'Ponteggio', price: 450, qty: 1, billing: 'fixed' }] },
  GENERICA: { id: 'g', type: 'GENERICA', date: '20/12/2026', pdfLanguage: 'it', discount: 7.35, totalCost: 0, workItems: [
    { id: 'm', name: 'Manodopera', price: 40, qty: 1.25, billing: 'per_hour' }, { id: 'z', name: 'Zero', price: 99, qty: 0, billing: 'fixed' }, { id: 'r', name: 'Rasatura', price: 11.35, qty: 17.4, billing: 'per_sqm' }] },
};
// What the stored row looks like: JSON round-trip of the priced quote (jsonb).
const stored = quote => JSON.parse(JSON.stringify(priced(quote)));
const generic = (workItems, patch = {}) => ({ id: 'x', type: 'GENERICA', date: '20/12/2026', discount: 0, totalCost: 0, workItems, ...patch });
// 0.0.3 documents: no VAT, no rounding, no payment plan; the three historical amounts are compared.
const legacy = totals => {
  assert.equal(totals.vatMode, 'esclusa');
  assert.equal(totals.vatCents, 0);
  assert.equal(totals.roundingCents, 0);
  assert.equal(totals.netCents, totals.totalCents);
  assert.equal(totals.depositCents, null);
  return { subtotalCents: totals.subtotalCents, discountCents: totals.discountCents, totalCents: totals.totalCents };
};
const expectFail = (result, code) => {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.code, code, result.reason);
  assert.equal(result.retry, 'after-review');
  assert.equal(result.error, QUOTE_TOTALS_MESSAGES[code]);
  assert.match(result.error, /Nessun messaggio è stato inviato\.$/);
};

for (const [name, quote] of Object.entries(fixtures)) {
  test(`server total equals the UI/PDF domain total: ${name}`, () => {
    const result = recomputeStoredQuote(stored(quote));
    assert.equal(result.ok, true, result.reason);
    const ui = totals(quote); // what the editor and the PDF ("Totale netto") show
    assert.deepEqual(legacy(result.totals), { subtotalCents: cents(ui.subtotal), discountCents: cents(ui.discount), totalCents: cents(ui.totalCost) });
    assert.equal(result.totals.totalCents, cents(priced(quote).totalCost), 'stored total written by priced()');
    assert.equal(result.totals.subtotalCents - result.totals.discountCents, result.totals.totalCents);
    for (const value of Object.values(legacy(result.totals))) assert.ok(Number.isSafeInteger(value));
    assert.equal(verifyClientTotal(stored(quote), cents(ui.totalCost)).ok, true);
  });
}

test('1,25 h × 40 € = 50,00 € and quantity 0 counts 0', () => {
  const result = recomputeStoredQuote(generic([
    { name: 'Ore', price: 40, qty: 1.25, billing: 'per_hour' },
    { name: 'Zero', price: 99, qty: 0, billing: 'fixed' },
  ]));
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(legacy(result.totals), { subtotalCents: 5000, discountCents: 0, totalCents: 5000 });
});

test('missing quantity defaults to 1, as in the editor', () => {
  const result = recomputeStoredQuote(generic([{ name: 'Pulizia', price: 90, billing: 'fixed' }]));
  assert.deepEqual(legacy(result.totals), { subtotalCents: 9000, discountCents: 0, totalCents: 9000 });
});

test('discount equal to the subtotal is allowed; one cent more is not finalizable', () => {
  const items = [{ name: 'Ore', price: 40, qty: 1.25, billing: 'per_hour' }];
  const atLimit = recomputeStoredQuote(generic(items, { discount: 50 }));
  assert.deepEqual(legacy(atLimit.totals), { subtotalCents: 5000, discountCents: 5000, totalCents: 0 });
  assert.equal(verifyClientTotal(generic(items, { discount: 50 }), 0).ok, true);
  expectFail(recomputeStoredQuote(generic(items, { discount: 50.01 })), 'QUOTE_NOT_FINALIZABLE');
  expectFail(recomputeStoredQuote(generic(items, { discount: -1 })), 'QUOTE_NOT_FINALIZABLE');
});

test('finalization rules of the editor block the send', () => {
  expectFail(recomputeStoredQuote(generic([])), 'QUOTE_NOT_FINALIZABLE'); // empty document
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [] }), 'QUOTE_NOT_FINALIZABLE');
  expectFail(recomputeStoredQuote(generic([{ name: 'Neg', price: 10, qty: -1, billing: 'fixed' }])), 'QUOTE_NOT_FINALIZABLE');
  // A negative row price is a deduction line, accepted by the editor and the PDF too.
  assert.equal(recomputeStoredQuote(generic([{ name: 'Base', price: 100, qty: 1, billing: 'fixed' }, { name: 'Neg', price: -10, qty: 1, billing: 'fixed' }])).ok, true);
  expectFail(recomputeStoredQuote(generic([{ name: 'Strano', price: 10, qty: 1, billing: 'per_week' }])), 'QUOTE_NOT_FINALIZABLE');
  const negativeExtra = room([{ id: 'c', kind: 'custom', name: 'Extra', type: 'fixed', price: -5, quantity: 1 }]);
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [negativeExtra] }), 'QUOTE_NOT_FINALIZABLE');
  const badBilling = room([{ id: 'c', kind: 'custom', name: 'Extra', type: 'monthly', price: 5, quantity: 1 }]);
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [badBilling] }), 'QUOTE_NOT_FINALIZABLE');
});

test('client total mismatch is refused, exactly to the cent', () => {
  const quote = stored(fixtures.GENERICA);
  const total = recomputeStoredQuote(quote).totals.totalCents;
  for (const declared of [total + 1, total - 1, 0]) {
    const result = verifyClientTotal(quote, declared);
    expectFail(result, 'QUOTE_TOTAL_MISMATCH');
    assert.equal(result.status, 409);
  }
  assert.equal(QUOTE_TOTALS_MESSAGES.QUOTE_TOTAL_MISMATCH,
    'Il totale del documento non corrisponde ai dati sincronizzati: rigenera il PDF. Nessun messaggio è stato inviato.');
  // A local, unsynced edit: the PDF shows the new total, the server still has the old data.
  const edited = { ...fixtures.GENERICA, discount: 0 };
  expectFail(verifyClientTotal(quote, cents(totals(edited).totalCost)), 'QUOTE_TOTAL_MISMATCH');
});

test('client total must be non-negative integer cents', () => {
  const quote = stored(fixtures.ESTERNI);
  const total = recomputeStoredQuote(quote).totals.totalCents;
  for (const declared of [total / 100, String(total), total + 0.5, -1, NaN, Infinity, null, undefined, {}, 2 ** 60]) {
    const result = verifyClientTotal(quote, declared);
    expectFail(result, 'QUOTE_TOTAL_INVALID');
    assert.equal(result.status, 400);
  }
});

test('verifyClientTotal passes recomputation failures through', () => {
  expectFail(verifyClientTotal('nope', 0), 'QUOTE_DATA_INVALID');
  expectFail(verifyClientTotal(generic([]), 0), 'QUOTE_NOT_FINALIZABLE');
});

test('non-object or wrong-type stored data is invalid', () => {
  for (const value of [null, undefined, 'quote', 42, true, [], [fixtures.GENERICA], new Date(), new Map()]) {
    expectFail(recomputeStoredQuote(value), 'QUOTE_DATA_INVALID');
  }
  expectFail(recomputeStoredQuote({ ...fixtures.GENERICA, type: 'ALTRO' }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote({ ...fixtures.GENERICA, type: undefined }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote({ ...fixtures.GENERICA, workItems: 'many' }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: { 0: fixtures.INTERNI.rooms[0] } }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote({ ...fixtures.GENERICA, schemaVersion: 3 }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote({ ...fixtures.GENERICA, schemaVersion: '1' }), 'QUOTE_DATA_INVALID');
});

test('strings, NaN, Infinity and absurd magnitudes in numbers are invalid', () => {
  const bad = ['40', NaN, Infinity, -Infinity, 1e300, true, {}, []];
  for (const value of bad) {
    expectFail(recomputeStoredQuote(generic([{ name: 'Ore', price: value, qty: 1, billing: 'fixed' }])), 'QUOTE_DATA_INVALID');
    expectFail(recomputeStoredQuote(generic([{ name: 'Ore', price: 1, qty: value, billing: 'fixed' }])), 'QUOTE_DATA_INVALID');
    expectFail(recomputeStoredQuote(generic([{ name: 'Ore', price: 1, qty: 1, billing: 'fixed' }], { discount: value })), 'QUOTE_DATA_INVALID');
    expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [room(fixtures.INTERNI.rooms[0].extras, { areaWalls: value })] }), 'QUOTE_DATA_INVALID');
    expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [room([{ id: 'c', name: 'X', type: 'fixed', price: 1, quantity: value }])] }), 'QUOTE_DATA_INVALID');
  }
  // Negative derived areas are never legitimate.
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [room(fixtures.INTERNI.rooms[0].extras, { totalArea: -1 })] }), 'QUOTE_DATA_INVALID');
  // Missing areas on a room cannot be priced.
  const { areaWalls: _drop, ...noArea } = fixtures.INTERNI.rooms[0];
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [noArea] }), 'QUOTE_DATA_INVALID');
});

test('huge arrays are rejected before pricing', () => {
  const item = { name: 'Ore', price: 1, qty: 1, billing: 'fixed' };
  expectFail(recomputeStoredQuote(generic(Array.from({ length: QUOTE_LIMITS.workItems + 1 }, () => item))), 'QUOTE_DATA_INVALID');
  assert.equal(recomputeStoredQuote(generic(Array.from({ length: QUOTE_LIMITS.workItems }, () => item))).ok, true);
  const r = fixtures.INTERNI.rooms[0];
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: Array.from({ length: QUOTE_LIMITS.rooms + 1 }, () => r) }), 'QUOTE_DATA_INVALID');
  const extras = Array.from({ length: QUOTE_LIMITS.extrasPerRoom + 1 }, (_, i) => ({ id: `c${i}`, name: 'X', type: 'fixed', price: 1, quantity: 1 }));
  expectFail(recomputeStoredQuote({ ...fixtures.INTERNI, rooms: [room(extras)] }), 'QUOTE_DATA_INVALID');
  // A sparse array with a giant length is rejected without iterating it.
  const sparse = []; sparse.length = 2 ** 31;
  expectFail(recomputeStoredQuote(generic(sparse)), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote(generic([{ ...item, name: 'x'.repeat(QUOTE_LIMITS.stringLength + 1) }])), 'QUOTE_DATA_INVALID');
});

test('prototype-pollution keys are rejected and never pollute Object.prototype', () => {
  const hostile = [
    '{"type":"GENERICA","discount":0,"__proto__":{"totalCost":1},"workItems":[{"name":"a","price":1,"qty":1,"billing":"fixed"}]}',
    '{"type":"GENERICA","discount":0,"workItems":[{"name":"a","price":1,"qty":1,"billing":"fixed","__proto__":{"price":999}}]}',
    '{"type":"GENERICA","discount":0,"constructor":{"prototype":{"polluted":true}},"workItems":[{"name":"a","price":1,"qty":1,"billing":"fixed"}]}',
    '{"type":"INTERNI","discount":0,"rooms":[{"surfaceType":"TUTTO","areaWalls":1,"areaCeiling":1,"totalArea":2,"extras":[{"type":"fixed","price":1,"__proto__":{"quantity":1000}}]}]}',
    '{"type":"INTERNI","discount":0,"rooms":[{"surfaceType":"TUTTO","areaWalls":1,"areaCeiling":1,"totalArea":2,"prototype":{},"extras":[]}]}',
  ];
  for (const json of hostile) expectFail(recomputeStoredQuote(JSON.parse(json)), 'QUOTE_DATA_INVALID');
  assert.equal({}.polluted, undefined);
  assert.equal({}.totalCost, undefined);
  assert.equal({}.price, undefined);
  // Objects with an exotic prototype are not plain JSON objects.
  expectFail(recomputeStoredQuote(Object.create({ type: 'GENERICA', workItems: [] })), 'QUOTE_DATA_INVALID');
});

test('unknown fields are ignored and never change the total', () => {
  const quote = stored(fixtures.GENERICA);
  const base = recomputeStoredQuote(quote).totals;
  const noisy = { ...quote, totalCost: 123456, subtotal: 1, rooms: [{ hostile: true }], extraneous: { deep: [1, 2, 3] },
    workItems: quote.workItems.map(item => ({ ...item, subtotal: 99999, amountCents: 1 })) };
  assert.deepEqual(recomputeStoredQuote(noisy).totals, base);
  // A null-prototype object (e.g. from a safe JSON parser) is accepted.
  const nullProto = Object.assign(Object.create(null), quote);
  assert.deepEqual(recomputeStoredQuote(nullProto).totals, base);
});

test('the stored totalCost is never trusted: recomputation wins', () => {
  const quote = { ...stored(fixtures.ESTERNI), totalCost: 1 };
  const result = recomputeStoredQuote(quote);
  assert.equal(result.totals.totalCents, cents(totals(fixtures.ESTERNI).totalCost));
  expectFail(verifyClientTotal(quote, 100), 'QUOTE_TOTAL_MISMATCH');
});

test('the module makes no network calls and imports no browser or network code', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('network call from quoteTotals'); };
  try {
    const fresh = await import(`../api/_lib/quoteTotals.ts?no-network=${Date.now()}`);
    for (const quote of Object.values(fixtures)) {
      assert.equal(fresh.recomputeStoredQuote(stored(quote)).ok, true);
      assert.equal(fresh.verifyClientTotal(stored(quote), cents(totals(quote).totalCost)).ok, true);
    }
    fresh.recomputeStoredQuote('hostile');
  } finally {
    globalThis.fetch = previous;
  }
  // Static check of the import graph: only pure domain modules and types, transitively.
  const seen = new Set();
  const walk = url => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|WebSocket|indexedDB|localStorage|\bwindow\.|\bdocument\./, url.pathname);
    for (const [, spec] of source.matchAll(/^\s*import\s+[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
      assert.ok(spec.startsWith('.'), `${url.pathname} imports package ${spec}`);
      assert.doesNotMatch(spec, /services|integrations|hooks|components|pages/, `${url.pathname} imports ${spec}`);
      walk(new URL(/\.tsx?$/.test(spec) ? spec : `${spec}.ts`, url));
    }
  };
  walk(new URL('../api/_lib/quoteTotals.ts', import.meta.url));
  assert.ok(seen.size > 3);
});

// ---------------------------------------------------------------------------
// #59: stored documents with `pricing` (schemaVersion 2).
// ---------------------------------------------------------------------------
import { quotePricing } from '../src/domain/quote.ts';

const withPricing = (pricing, workItems = fixtures.GENERICA.workItems) =>
  ({ ...stored(generic(workItems, { pricing })), schemaVersion: 2 });

test('server recomputes VAT, deposit and balance exactly like the editor', () => {
  const doc = withPricing({ vat: { mode: 'rate', ratePct: 22 }, discount: { kind: 'percent', pct: 10 }, roundTo: 20000, payment: { depositPct: 30 }, validityDays: 30 });
  const result = recomputeStoredQuote(doc);
  assert.equal(result.ok, true, result.reason);
  const b = quotePricing(doc);
  assert.deepEqual(result.totals, {
    subtotalCents: b.subtotalCents, discountCents: b.discountCents, roundingCents: b.roundingCents, netCents: 20000,
    vatCents: 4400, totalCents: 24400, vatMode: 'rate', vatRatePct: 22, depositCents: 7320, balanceCents: 17080,
  });
  assert.equal(verifyClientTotal(doc, 24400).ok, true);
  // The net (VAT-free) total is not the document total any more: refused.
  expectFail(verifyClientTotal(doc, 20000), 'QUOTE_TOTAL_MISMATCH');
});

test('forfettario and IVA esclusa compute no VAT; optional rows never reach the total', () => {
  const items = [...fixtures.GENERICA.workItems, { id: 'o', name: 'Opzione', price: 500, qty: 1, billing: 'per_piece', optional: true }];
  for (const mode of ['forfettario', 'esclusa']) {
    const result = recomputeStoredQuote(withPricing({ vat: { mode } }, items));
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.totals.vatCents, 0);
    assert.equal(result.totals.totalCents, result.totals.netCents);
    assert.equal(result.totals.subtotalCents, recomputeStoredQuote(stored(fixtures.GENERICA)).totals.subtotalCents);
  }
});

test('pricing values out of range are not finalizable; malformed pricing is invalid data', () => {
  for (const pricing of [
    { vat: { mode: 'rate', ratePct: 0 } },
    { vat: { mode: 'rate', ratePct: 120 } },
    { vat: { mode: 'esclusa' }, discount: { kind: 'percent', pct: 101 } },
    { vat: { mode: 'esclusa' }, discount: { kind: 'amount', cents: 99_999_999 } },
    { vat: { mode: 'esclusa' }, roundTo: 99_999_999 },
    { vat: { mode: 'esclusa' }, payment: { depositCents: 99_999_999 } },
    { vat: { mode: 'esclusa' }, payment: { depositPct: 150 } },
    { vat: { mode: 'esclusa' }, validityDays: 0 },
    { vat: { mode: 'esclusa' }, discount: { kind: 'amount', cents: 10.5 } },
  ]) expectFail(recomputeStoredQuote(withPricing(pricing)), 'QUOTE_NOT_FINALIZABLE');
  for (const pricing of [
    'x', [], { vat: 'rate' }, { vat: { mode: 'gratis' } }, { vat: { mode: 'rate' } }, { vat: { mode: 'rate', ratePct: '22' } },
    { vat: { mode: 'esclusa' }, discount: { kind: 'gift', cents: 1 } }, { vat: { mode: 'esclusa' }, payment: { depositPct: '30' } },
    JSON.parse('{"vat":{"mode":"esclusa"},"__proto__":{"x":1}}'),
  ]) expectFail(recomputeStoredQuote({ ...withPricing({ vat: { mode: 'esclusa' } }), pricing }), 'QUOTE_DATA_INVALID');
  expectFail(recomputeStoredQuote(withPricing({ vat: { mode: 'esclusa' } }, [{ id: 'x', name: 'x', price: 1, billing: 'fixed', optional: 'yes' }])), 'QUOTE_DATA_INVALID');
});

test('new units are priced like the others on the server', () => {
  const result = recomputeStoredQuote(stored(generic([
    { id: 'm', name: 'Battiscopa', price: 6.5, qty: 23.6, billing: 'per_m' },
    { id: 'p', name: 'Placche', price: 3.2, qty: 14, billing: 'per_piece' },
  ])));
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.totals.totalCents, 15340 + 4480);
});
