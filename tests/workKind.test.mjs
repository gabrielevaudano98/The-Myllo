import assert from 'node:assert/strict';
import test from 'node:test';
import { SurfaceType } from '../types.ts';
import { extraKind, isPaintingExtra, roomTotals, withWorkKinds } from '../src/domain/quote.ts';
import { roomPricingIssues, roomRows } from '../src/domain/roomLines.ts';

// #79: the work code (kind) and the billing type are independent of the display name.
// Synthetic 40 m² room: 28 m² walls + 12 m² ceiling.
const base = {
  name: 'Sala prova', surfaceType: SurfaceType.ALL, priceMode: 'unified', paintCostPerSqm: 8,
  ceilingPaintCost: 6, areaWalls: 28, areaCeiling: 12, totalArea: 40,
};
const shape = ({ extraId, kind, name, unit, qty, price, amountCents }) => ({ extraId, kind, name, unit, qty, price, amountCents });
const sum = rows => rows.reduce((total, row) => total + row.amountCents, 0);
const clone = value => JSON.parse(JSON.stringify(value));

test('#79 legacy records resolve on read: exact "Tinteggiatura" is painting, anything else custom', () => {
  assert.equal(extraKind({ name: 'Tinteggiatura' }), 'painting');
  for (const name of ['tinteggiatura', 'Tinteggiatura ', 'Tinteggiatura pareti', 'Painting', '']) {
    assert.equal(extraKind({ name }), 'custom', name);
  }
  // A stored code always wins over the name, both ways.
  assert.equal(extraKind({ name: 'Pittura pareti', kind: 'painting' }), 'painting');
  assert.equal(extraKind({ name: 'Tinteggiatura', kind: 'custom' }), 'custom');
  // An unknown stored code is not trusted: fall back to the unambiguous legacy rule.
  assert.equal(extraKind({ name: 'Tinteggiatura', kind: 'boh' }), 'painting');
  assert.equal(extraKind({ name: 'Altro', kind: 'boh' }), 'custom');
});

test('#79 loading an old document does not rewrite it and keeps every amount', () => {
  const legacy = { ...base, extras: [
    { id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 99 },
    { id: 'r', name: 'Raschiatura', type: 'per_sqm', price: 6, appliedSurface: 'walls' },
    { id: 'h', name: 'Copertura Mobili', type: 'fixed', price: 50, quantity: 1 },
  ] };
  const stored = clone(legacy);
  const { rows, issues } = roomRows(legacy);
  assert.deepEqual(legacy, stored, 'reading never mutates the stored record');
  assert.deepEqual(issues, []);
  assert.deepEqual(rows.map(shape), [
    { extraId: 'p', kind: 'paint', name: 'Tinteggiatura', unit: 'mq', qty: 40, price: 8, amountCents: 32000 },
    { extraId: 'r', kind: 'extra', name: 'Raschiatura', unit: 'mq', qty: 28, price: 6, amountCents: 16800 },
    { extraId: 'h', kind: 'extra', name: 'Copertura Mobili', unit: 'un', qty: 1, price: 50, amountCents: 5000 },
  ]);
  assert.equal(roomTotals(legacy).totalCents, 53800);
});

test('#79 saving an old document writes the code without changing amounts; saving again is stable', () => {
  const extras = [
    { id: 'r', name: 'Raschiatura', type: 'per_sqm', price: 6, appliedSurface: 'walls' },
    { id: 'p', name: 'Tinteggiatura', type: 'per_hour', price: 25, quantity: 3 },
  ];
  const before = clone(extras);
  const saved = withWorkKinds(extras);
  assert.deepEqual(extras, before, 'the input array is not mutated');
  assert.deepEqual(saved.map(e => [e.id, e.kind]), [['r', 'custom'], ['p', 'painting']]);
  assert.deepEqual(saved.map(({ kind, ...rest }) => rest), before, 'only the code is added');
  assert.equal(roomTotals({ ...base, extras: saved }).totalCents, roomTotals({ ...base, extras }).totalCents);
  assert.equal(withWorkKinds(saved), saved, 'already coded extras are returned as they are');
  // Round trip through JSON (IndexedDB / Data API) keeps the code.
  assert.deepEqual(withWorkKinds(clone(saved)), saved);
});

test('#79 renaming or translating the painting keeps its billing, unit and amount', () => {
  const coded = withWorkKinds([
    { id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 0 },
    { id: 'h', name: 'Stuccatura', type: 'per_hour', price: 30, quantity: 2 },
  ]);
  const original = roomRows({ ...base, extras: coded });
  for (const name of ['Pittura pareti e soffitti', 'Painting', 'Peinture', 'tinteggiatura']) {
    const renamed = coded.map(e => (e.id === 'p' ? { ...e, name } : e));
    const { rows, totalCents, issues } = roomRows({ ...base, extras: renamed });
    assert.deepEqual(issues, []);
    assert.equal(totalCents, original.totalCents, name);
    assert.deepEqual(rows.map(r => ({ ...shape(r), name: undefined })), original.rows.map(r => ({ ...shape(r), name: undefined })));
    assert.equal(rows[0].name, name);
    assert.equal(rows[0].kind, 'paint');
  }
  // Split walls/ceiling also follows the code, not the name.
  const split = { ...base, priceMode: 'split', extras: coded.map(e => (e.id === 'p' ? { ...e, name: 'Painting' } : e)) };
  assert.deepEqual(roomRows(split).rows.filter(r => r.kind === 'paint').map(r => [r.surface, r.amountCents]), [['walls', 22400], ['ceiling', 7200]]);
});

test('#79 a custom work named "Tinteggiatura" after save is not priced as the painting', () => {
  const extras = [{ id: 'c', name: 'Tinteggiatura', kind: 'custom', type: 'fixed', price: 120, quantity: 1 }];
  const { rows } = roomRows({ ...base, extras });
  assert.deepEqual(rows.map(r => [r.kind, r.amountCents]), [['extra', 12000]]);
  assert.equal(isPaintingExtra(extras[0]), false);
});

test('#79 reordering two similar items changes neither the amount nor the number of rows', () => {
  const similar = [
    { id: 'a', name: 'Verniciatura porta', type: 'fixed', price: 85, quantity: 2 },
    { id: 'b', name: 'Verniciatura porta', type: 'fixed', price: 85, quantity: 1 },
    { id: 'p', name: 'Pittura', kind: 'painting', type: 'per_sqm', price: 0 },
  ];
  const forward = roomRows({ ...base, extras: similar });
  const reversed = roomRows({ ...base, extras: [...similar].reverse() });
  assert.equal(forward.rows.length, 3);
  assert.equal(reversed.rows.length, 3);
  assert.equal(reversed.totalCents, forward.totalCents);
  assert.equal(sum(reversed.rows), reversed.totalCents);
  const byId = rows => Object.fromEntries(rows.map(r => [r.extraId, r.amountCents]));
  assert.deepEqual(byId(reversed.rows), byId(forward.rows));
  assert.deepEqual(byId(forward.rows), { a: 17000, b: 8500, p: 32000 });
});

test('#79 two legacy "Tinteggiatura" extras: amounts are preserved and, once saved, reorder is stable', () => {
  const legacy = [
    { id: 'p1', name: 'Tinteggiatura', type: 'per_sqm', price: 0 },
    { id: 'p2', name: 'Tinteggiatura', type: 'fixed', price: 100, quantity: 1 },
  ];
  const before = roomRows({ ...base, extras: legacy });
  // Legacy reading: the first one is the painting, the second one stays a normal extra (no skipped row).
  assert.deepEqual(before.rows.map(r => [r.extraId, r.kind, r.amountCents]), [['p1', 'paint', 32000], ['p2', 'extra', 10000]]);
  const saved = withWorkKinds(legacy);
  assert.deepEqual(saved.map(e => e.kind), ['painting', 'custom']);
  const after = roomRows({ ...base, extras: [...saved].reverse() });
  assert.equal(after.totalCents, before.totalCents);
  assert.deepEqual(after.rows.map(r => [r.extraId, r.kind, r.amountCents]), [['p1', 'paint', 32000], ['p2', 'extra', 10000]]);
});

test('#79 a second painting-coded extra is validated and priced as a normal extra', () => {
  const extras = [
    { id: 'p1', name: 'Pittura', kind: 'painting', type: 'per_sqm', price: 0 },
    { id: 'p2', name: 'Pittura bis', kind: 'painting', type: 'per_sqm', price: 5, appliedSurface: 'custom', manualArea: 0 },
  ];
  // The second one uses a custom area, so an empty area must be reported, not silently priced at 0.
  assert.match(roomPricingIssues({ ...base, extras }).join(' '), /superficie maggiore di zero per «Pittura bis»/);
  assert.deepEqual(withWorkKinds(extras).map(e => e.kind), ['painting', 'custom']);
});

test('#79 the invalid painting price message names the renamed row', () => {
  const extras = [{ id: 'p', name: 'Painting', kind: 'painting', type: 'per_sqm', price: Number.NaN }];
  assert.deepEqual(roomPricingIssues({ ...base, paintCostPerSqm: Number.NaN, extras }), ['Inserisci un prezzo valido per «Painting».']);
});
