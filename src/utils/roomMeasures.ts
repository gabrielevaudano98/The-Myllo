import { SurfaceType } from '../../types.ts';
import type { Dimensions, ExtraItem } from '../../types.ts';

export type MeasureField = keyof Dimensions | 'manualWalls' | 'manualCeiling';

export const isPositiveMeasure = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export function getRoomMeasures(
  mode: 'auto' | 'manual',
  surface: SurfaceType,
  dims: Dimensions,
  manualWalls: number,
  manualCeiling: number,
) {
  const hasWalls = surface !== SurfaceType.CEILING;
  const hasCeiling = surface !== SurfaceType.WALLS;
  const errors: Partial<Record<MeasureField, string>> = {};
  const validate = (field: MeasureField, value: number, message: string) => {
    if (isPositiveMeasure(value)) return value;
    errors[field] = message;
    return 0;
  };

  let areaWalls = 0;
  let areaCeiling = 0;
  if (mode === 'auto') {
    const length = validate('length', dims.length, 'Inserisci una lunghezza valida maggiore di zero.');
    const width = validate('width', dims.width, 'Inserisci una larghezza valida maggiore di zero.');
    const height = hasWalls
      ? validate('height', dims.height, 'Inserisci un’altezza valida maggiore di zero.')
      : 0;
    if (length && width) {
      areaWalls = height ? (length + width) * 2 * height : 0;
      areaCeiling = hasCeiling ? length * width : 0;
    }
    if (!Number.isFinite(areaWalls + areaCeiling) || (hasWalls && height && length && width && !areaWalls) ||
        (hasCeiling && length && width && !areaCeiling)) {
      errors.length = 'Controlla lunghezza e larghezza. La superficie calcolata non è valida.';
      areaWalls = 0;
      areaCeiling = 0;
    }
  } else {
    if (hasWalls) areaWalls = validate('manualWalls', manualWalls, 'Inserisci i m² delle pareti, maggiori di zero.');
    if (hasCeiling) areaCeiling = validate('manualCeiling', manualCeiling, 'Inserisci i m² del soffitto, maggiori di zero.');
    if (!Number.isFinite(areaWalls + areaCeiling)) {
      errors.manualWalls = 'Riduci i m² delle pareti. La superficie totale è troppo grande.';
      areaWalls = 0;
      areaCeiling = 0;
    }
  }
  return { areaWalls, areaCeiling, totalArea: areaWalls + areaCeiling, errors };
}

export const hasInvalidCustomArea = (extra: ExtraItem) =>
  extra.type === 'per_sqm' && extra.appliedSurface === 'custom' && !isPositiveMeasure(extra.manualArea);

export function getExtraAppliedArea(extra: ExtraItem, areaWalls: number, areaCeiling: number) {
  if (extra.appliedSurface === 'custom') return isPositiveMeasure(extra.manualArea) ? extra.manualArea : 0;
  if (extra.appliedSurface === 'walls') return areaWalls;
  if (extra.appliedSurface === 'ceiling') return areaCeiling;
  return areaWalls + areaCeiling;
}
