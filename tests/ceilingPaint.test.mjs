import assert from 'node:assert/strict';
import test from 'node:test';
import { SurfaceType } from '../types.ts';
import { roomRows } from '../src/domain/roomLines.ts';
import { ceilingPaintFields, ceilingRate, initialCeilingPaint, paintLabel, parsePaintState } from '../src/domain/ceilingPaint.ts';

// Synthetic room: 40 m² walls at 15 €/m², 12 m² ceiling with a different finish.
const room = (ceiling) => ({
  id: 'r1', name: 'Sala prova', surfaceType: SurfaceType.ALL, priceMode: 'split',
  paintType: 'Finitura A', paintCostPerSqm: 15,
  dimensions: { length: 0, width: 0, height: 0 },
  areaWalls: 40, areaCeiling: 12, totalArea: 52,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 0, appliedSurface: 'all' }],
  roomTotalCost: 0, clientNotes: 'nota iniziale',
  ...ceiling,
});

/** Same steps as the editor: open the room, keep every field, save it again. */
const reopenAndSave = (saved, edit = {}) => {
  const ceiling = initialCeilingPaint(saved);
  const wall = parsePaintState(saved.paintType);
  return {
    ...saved,
    paintType: paintLabel(wall.type, wall.customColor),
    ...ceilingPaintFields(saved.priceMode, saved.surfaceType, ceiling),
    ...edit,
  };
};
const amounts = (r) => roomRows(r).rows.map(({ surface, price, qty, amountCents }) => ({ surface, price, qty, amountCents }));

for (const [label, cost, ceilingCents, source] of [
  ['explicit zero', 0, 0, 'explicit'],
  ['explicit 10', 10, 12000, 'explicit'],
  ['absent rate', undefined, 18000, 'inherited'],
]) {
  test(`#90 "Finitura B" with ${label} survives reopen, product and amounts unchanged`, () => {
    const saved = room({ ceilingPaintType: 'Finitura B', ...(cost === undefined ? {} : { ceilingPaintCost: cost }) });
    const ceiling = initialCeilingPaint(saved);
    assert.equal(ceiling.type, 'Finitura B');
    assert.equal(ceiling.price, cost);
    assert.notEqual(ceiling.type, 'Sikkens Tex Acril');
    assert.deepEqual(ceilingRate(saved.paintCostPerSqm, ceiling.price), { price: cost ?? 15, source });

    const before = amounts(saved);
    assert.deepEqual(before.find(r => r.surface === 'ceiling'), { surface: 'ceiling', price: cost ?? 15, qty: 12, amountCents: ceilingCents });
    assert.equal(before.find(r => r.surface === 'walls').amountCents, 60000);

    const after = reopenAndSave(saved, { clientNotes: 'solo nota modificata' });
    assert.equal(after.ceilingPaintType, 'Finitura B');
    assert.equal(after.ceilingPaintCost, cost);
    assert.equal('ceilingPaintCost' in after && after.ceilingPaintCost !== undefined, cost !== undefined);
    assert.deepEqual(amounts(after), before);
    assert.equal(roomRows(after).totalCents, roomRows(saved).totalCents);
  });
}

test('#90 colour code and legacy labels round-trip unchanged', () => {
  for (const label of ['Finitura B (NCS 0502-Y)', 'Sigma Polysatin', 'Personalizzato: Bianco']) {
    const saved = room({ ceilingPaintType: label, ceilingPaintCost: 0 });
    const out = reopenAndSave(saved);
    assert.equal(out.ceilingPaintType, label === 'Personalizzato: Bianco' ? 'Vernice personalizzata (Bianco)' : label);
    assert.equal(out.ceilingPaintCost, 0);
  }
});

test('#90 a new or unsaved ceiling never gets a catalogue product or price automatically', () => {
  const fresh = initialCeilingPaint(undefined);
  assert.deepEqual(fresh, { type: '', customColor: '', price: undefined });
  const saved = ceilingPaintFields('split', SurfaceType.ALL, fresh);
  assert.deepEqual(saved, { ceilingPaintType: undefined, ceilingPaintCost: undefined });
  // Inherits the wall rate, consistent with roomLines and the PDF.
  assert.deepEqual(ceilingRate(15, fresh.price), { price: 15, source: 'inherited' });
  assert.deepEqual(ceilingRate(15, NaN), { price: 15, source: 'inherited' });
});

test('#90 unified rooms or single surfaces do not store ceiling fields', () => {
  const ceiling = { type: 'Finitura B', customColor: '', price: 0 };
  assert.deepEqual(ceilingPaintFields('unified', SurfaceType.ALL, ceiling), { ceilingPaintType: undefined, ceilingPaintCost: undefined });
  assert.deepEqual(ceilingPaintFields('split', SurfaceType.WALLS, ceiling), { ceilingPaintType: undefined, ceilingPaintCost: undefined });
});
