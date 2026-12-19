import assert from 'node:assert/strict';
import test from 'node:test';
import { SurfaceType } from '../types.ts';
import { getExtraAppliedArea, getRoomMeasures, hasInvalidCustomArea } from '../src/utils/roomMeasures.ts';

const dims = { length: 4, width: 3, height: 0 };

test('validates the active manual surface and ignores hidden areas', () => {
  const walls = getRoomMeasures('manual', SurfaceType.WALLS, dims, 0, 12);
  assert.ok(walls.errors.manualWalls);
  assert.equal(walls.totalArea, 0);

  const all = getRoomMeasures('manual', SurfaceType.ALL, dims, -10, 12);
  assert.ok(all.errors.manualWalls);
  assert.equal(all.areaCeiling, 12);

  const ceiling = getRoomMeasures('manual', SurfaceType.CEILING, dims, Infinity, 12);
  assert.deepEqual(ceiling.errors, {});
  assert.equal(ceiling.totalArea, 12);
});

test('requires length and width but ignores height for an automatic ceiling', () => {
  const ceiling = getRoomMeasures('auto', SurfaceType.CEILING, dims, 0, 0);
  assert.deepEqual(ceiling.errors, {});
  assert.equal(ceiling.totalArea, 12);
  assert.ok(getRoomMeasures('auto', SurfaceType.ALL, dims, 0, 0).errors.height);
  assert.ok(getRoomMeasures('auto', SurfaceType.CEILING, { ...dims, width: NaN }, 0, 0).errors.width);
});

test('restores the ceiling area when all surfaces are selected again', () => {
  const areas = [SurfaceType.ALL, SurfaceType.WALLS, SurfaceType.ALL].map(
    (surface) => getRoomMeasures('manual', surface, dims, 68, 12).totalArea,
  );
  assert.deepEqual(areas, [80, 68, 80]);
});

test('an unfinished custom area contributes zero instead of the full 80 m²', () => {
  const extra = { type: 'per_sqm', appliedSurface: 'custom', price: 10 };
  for (const manualArea of [undefined, 0, -3, NaN, Infinity]) {
    const draft = { ...extra, manualArea };
    assert.equal(hasInvalidCustomArea(draft), true);
    assert.equal(getExtraAppliedArea(draft, 68, 12) * draft.price, 0);
  }
  const complete = { ...extra, manualArea: 3 };
  assert.equal(hasInvalidCustomArea(complete), false);
  assert.equal(getExtraAppliedArea(complete, 68, 12) * complete.price, 30);
});

test('#86 issue cases: walls 0 + ceiling 12 rejected, all −10 + 12 rejected, auto ceiling 4×3 h0 accepted', () => {
  const results = [
    getRoomMeasures('manual', SurfaceType.WALLS, dims, 0, 12),
    getRoomMeasures('manual', SurfaceType.ALL, dims, -10, 12),
    getRoomMeasures('auto', SurfaceType.CEILING, dims, 0, 0),
  ].map(({ errors }) => Object.keys(errors).length === 0);
  assert.deepEqual(results, [false, false, true]);
  // The error names the field to fix.
  assert.deepEqual(Object.keys(getRoomMeasures('manual', SurfaceType.ALL, dims, -10, 12).errors), ['manualWalls']);
  for (const bad of [NaN, Infinity, -1]) {
    assert.ok(getRoomMeasures('manual', SurfaceType.CEILING, dims, 20, bad).errors.manualCeiling);
  }
});

test('#86 automatic mode keeps measures when switching All → Walls → All', () => {
  const room = { length: 4, width: 3, height: 2.7 };
  const areas = [SurfaceType.ALL, SurfaceType.WALLS, SurfaceType.ALL].map((surface) => {
    const { areaWalls, areaCeiling, errors } = getRoomMeasures('auto', surface, room, 0, 0);
    assert.deepEqual(errors, {});
    return [Math.round(areaWalls * 100) / 100, areaCeiling];
  });
  assert.deepEqual(areas, [[37.8, 12], [37.8, 0], [37.8, 12]]);
});

test('#86 reopening a saved manual room reproduces the same measures and amounts', async () => {
  const { roomRows } = await import('../src/domain/roomLines.ts');
  const saved = {
    surfaceType: SurfaceType.ALL, priceMode: 'unified', paintCostPerSqm: 15,
    areaWalls: 40, areaCeiling: 12, totalArea: 52,
    extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 0, appliedSurface: 'all' }],
  };
  const reopened = getRoomMeasures('manual', saved.surfaceType, { length: 0, width: 0, height: 0 }, saved.areaWalls, saved.areaCeiling);
  assert.deepEqual(reopened.errors, {});
  const again = { ...saved, areaWalls: reopened.areaWalls, areaCeiling: reopened.areaCeiling, totalArea: reopened.totalArea };
  assert.equal(roomRows(again).totalCents, roomRows(saved).totalCents);
  assert.equal(roomRows(again).totalCents, 78000);
});
