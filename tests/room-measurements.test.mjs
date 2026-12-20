import assert from 'node:assert/strict';
import test from 'node:test';
import { SurfaceType } from '../types.ts';
import { getRoomMeasures, openingArea } from '../src/utils/roomMeasures.ts';
import { copyName, duplicateRoom, formatMeasure, measureBreakdown, newOpening } from '../src/domain/roomMeasurements.ts';
import { roomRows } from '../src/domain/roomLines.ts';

// Synthetic measures only (#43).
const base = { length: 4, width: 3.5, height: 2.7 };

test('walls and ceiling from length × width × height', () => {
  const m = getRoomMeasures('auto', SurfaceType.ALL, base, 0, 0);
  assert.deepEqual(m.errors, {});
  assert.equal(m.perimeter, 15);
  assert.equal(Number(m.grossWalls.toFixed(4)), 40.5);
  assert.equal(m.areaCeiling, 14);
  assert.equal(Number(m.totalArea.toFixed(4)), 54.5);
});

test('doors and windows are deducted from the walls only', () => {
  const openings = [
    { ...newOpening('door', 'd'), count: 2 },   // 2 × 0,80 × 2,10 = 3,36
    newOpening('window', 'w'),                   // 1,20 × 1,40 = 1,68
  ];
  const m = getRoomMeasures('auto', SurfaceType.ALL, { ...base, openings }, 0, 0);
  assert.deepEqual(m.errors, {});
  assert.equal(Number(m.openingsArea.toFixed(4)), 5.04);
  assert.equal(Number(m.areaWalls.toFixed(4)), 35.46);
  assert.equal(m.areaCeiling, 14, 'the ceiling is not reduced by openings');
  // Ceiling only: openings are ignored (they belong to walls).
  const ceiling = getRoomMeasures('auto', SurfaceType.CEILING, { ...base, openings }, 0, 0);
  assert.equal(ceiling.areaWalls, 0);
  assert.equal(ceiling.totalArea, 14);
});

test('openings: empty, zero and fractional counts give local errors; incomplete rows deduct nothing', () => {
  const openings = [{ id: 'a', kind: 'door', width: NaN, height: 2.1, count: 1 }, { id: 'b', kind: 'window', width: 1, height: 0, count: 1.5 }];
  const m = getRoomMeasures('auto', SurfaceType.WALLS, { ...base, openings }, 0, 0);
  assert.match(m.errors['opening:a:width'], /Inserisci/);
  assert.match(m.errors['opening:b:height'], /maggiore di zero/);
  assert.match(m.errors['opening:b:count'], /almeno 1/);
  assert.equal(m.openingsArea, 0);
  assert.equal(openingArea(openings[0]), 0);
});

test('openings larger than the walls are rejected instead of giving a negative area', () => {
  const openings = [{ id: 'x', kind: 'other', width: 10, height: 10, count: 1 }];
  const m = getRoomMeasures('auto', SurfaceType.WALLS, { ...base, openings }, 0, 0);
  assert.ok(m.errors.openings);
  assert.equal(m.areaWalls, 0);
});

test('empty and zero measures get different messages', () => {
  const empty = getRoomMeasures('auto', SurfaceType.ALL, { length: NaN, width: 3, height: 2.7 }, 0, 0);
  const zero = getRoomMeasures('auto', SurfaceType.ALL, { length: 0, width: 3, height: 2.7 }, 0, 0);
  assert.match(empty.errors.length, /Inserisci la lunghezza/);
  assert.match(zero.errors.length, /maggiore di zero/);
  const manualEmpty = getRoomMeasures('manual', SurfaceType.WALLS, base, NaN, 0);
  const manualZero = getRoomMeasures('manual', SurfaceType.WALLS, base, 0, 0);
  assert.notEqual(manualEmpty.errors.manualWalls, manualZero.errors.manualWalls);
});

test('the visible formula matches the stored areas', () => {
  const openings = [newOpening('door', 'd')];
  const b = measureBreakdown({ mode: 'auto', surfaceType: SurfaceType.ALL, dimensions: { ...base, openings }, manualWalls: 0, manualCeiling: 0 });
  assert.equal(b.complete, true);
  assert.deepEqual(b.lines.map(line => line.id), ['perimeter', 'walls', 'openings', 'ceiling']);
  assert.equal(b.lines[0].formula, '2 × (4,00 + 3,50)');
  assert.equal(b.lines[1].formula, '15,00 × 2,70');
  assert.equal(b.lines[1].value, '40,50 m²');
  assert.equal(b.lines[2].value, '−1,68 m²');
  assert.equal(b.lines[3].formula, '4,00 × 3,50');
  assert.equal(formatMeasure(b.totalArea, 'm²'), '52,82 m²');
  const incomplete = measureBreakdown({ mode: 'auto', surfaceType: SurfaceType.ALL, dimensions: { ...base, length: NaN }, manualWalls: 0, manualCeiling: 0 });
  assert.equal(incomplete.complete, false);
  assert.deepEqual(incomplete.lines, []);
});

test('recalculation is immediate: the painting total follows the deducted walls', () => {
  const room = (openings) => {
    const m = getRoomMeasures('auto', SurfaceType.WALLS, { ...base, openings }, 0, 0);
    return roomRows({ surfaceType: SurfaceType.WALLS, priceMode: 'unified', paintCostPerSqm: 10,
      areaWalls: m.areaWalls, areaCeiling: m.areaCeiling, totalArea: m.totalArea,
      extras: [{ id: 'p', name: 'Tinteggiatura', kind: 'painting', type: 'per_sqm', price: 10, appliedSurface: 'all' }] }).totalCents;
  };
  assert.equal(room([]), 40500);
  assert.equal(room([newOpening('window', 'w')]), 38820);
});

test('rooms saved before #43 (no openings) keep the same areas', () => {
  const legacy = getRoomMeasures('auto', SurfaceType.ALL, base, 0, 0);
  const withEmpty = getRoomMeasures('auto', SurfaceType.ALL, { ...base, openings: [] }, 0, 0);
  assert.equal(legacy.totalArea, withEmpty.totalArea);
});

test('copy names skip names in use', () => {
  assert.equal(copyName('Cucina', ['Cucina']), 'Cucina 2');
  assert.equal(copyName('Cucina 2', ['Cucina', 'Cucina 2', 'cucina 3']), 'Cucina 4');
  assert.equal(copyName('  ', []), 'Stanza 2');
});

test('duplicating a room copies measures and works with new ids, not notes or photos', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const room = {
    id: 'r1', name: 'Bagno', surfaceType: SurfaceType.ALL, priceMode: 'unified', paintType: 'Idropittura', paintCostPerSqm: 8,
    dimensions: { ...base, openings: [newOpening('door', 'o1')] }, areaWalls: 38.82, areaCeiling: 14, totalArea: 52.82,
    roomTotalCost: 422.56, extras: [{ id: 'e1', name: 'Tinteggiatura', kind: 'painting', type: 'per_sqm', price: 8 }],
    internalNotes: 'nota', clientNotes: 'cliente', referencePhotos: [{ id: 'p' }],
  };
  const copy = duplicateRoom(room, 'Bagno 2', id);
  assert.equal(copy.name, 'Bagno 2');
  assert.notEqual(copy.id, room.id);
  assert.notEqual(copy.extras[0].id, 'e1');
  assert.notEqual(copy.dimensions.openings[0].id, 'o1');
  assert.equal(copy.totalArea, room.totalArea);
  assert.equal(roomRows(copy).totalCents, roomRows(room).totalCents);
  assert.equal(copy.internalNotes, undefined);
  assert.equal(copy.referencePhotos, undefined);
  assert.equal(room.extras[0].id, 'e1', 'the original is not changed');
});
