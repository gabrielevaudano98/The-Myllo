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
