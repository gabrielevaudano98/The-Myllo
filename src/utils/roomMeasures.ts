import { SurfaceType } from '../../types.ts';
import type { Dimensions, ExtraItem, Opening } from '../../types.ts';

export type OpeningField = 'width' | 'height' | 'count';
export type MeasureField =
  | 'length' | 'width' | 'height' | 'manualWalls' | 'manualCeiling' | 'openings'
  | `opening:${string}:${OpeningField}`;

export const isPositiveMeasure = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Empty (not a number yet) and zero/negative get different, actionable messages (#43). */
const measureMessage = (value: unknown, empty: string, notPositive: string) =>
  typeof value === 'number' && Number.isFinite(value) ? notPositive : empty;

export const openingFieldKey = (id: string, field: OpeningField): MeasureField => `opening:${id}:${field}`;

/** Area of one opening row (width × height × count), 0 while the row is incomplete. */
export const openingArea = (opening: Pick<Opening, 'width' | 'height' | 'count'>) =>
  isPositiveMeasure(opening.width) && isPositiveMeasure(opening.height) && isPositiveMeasure(opening.count)
    ? opening.width * opening.height * opening.count : 0;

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
  const validate = (field: MeasureField, value: number, empty: string, notPositive: string) => {
    if (isPositiveMeasure(value)) return value;
    errors[field] = measureMessage(value, empty, notPositive);
    return 0;
  };

  let areaWalls = 0;
  let areaCeiling = 0;
  let grossWalls = 0;
  let openingsArea = 0;
  let perimeter = 0;
  if (mode === 'auto') {
    const length = validate('length', dims.length, 'Inserisci la lunghezza in metri, ad esempio 4,20.', 'La lunghezza deve essere maggiore di zero.');
    const width = validate('width', dims.width, 'Inserisci la larghezza in metri, ad esempio 3,50.', 'La larghezza deve essere maggiore di zero.');
    const height = hasWalls
      ? validate('height', dims.height, 'Inserisci l’altezza in metri, ad esempio 2,70.', 'L’altezza deve essere maggiore di zero.')
      : 0;
    if (length && width) {
      perimeter = (length + width) * 2;
      grossWalls = height ? perimeter * height : 0;
      areaCeiling = hasCeiling ? length * width : 0;
    }
    if (hasWalls) {
      for (const opening of dims.openings ?? []) {
        validate(openingFieldKey(opening.id, 'width'), opening.width, 'Inserisci la larghezza.', 'Deve essere maggiore di zero.');
        validate(openingFieldKey(opening.id, 'height'), opening.height, 'Inserisci l’altezza.', 'Deve essere maggiore di zero.');
        if (!(Number.isInteger(opening.count) && opening.count > 0)) {
          errors[openingFieldKey(opening.id, 'count')] = 'Indica quante sono, almeno 1.';
        }
        openingsArea += openingArea(opening);
      }
    }
    areaWalls = grossWalls - openingsArea;
    if (grossWalls > 0 && areaWalls <= 0) {
      errors.openings = 'Porte e finestre superano la superficie delle pareti: controlla le misure.';
      areaWalls = 0;
    }
    if (grossWalls === 0) areaWalls = 0;
    if (!Number.isFinite(areaWalls + areaCeiling) || (hasWalls && height && length && width && !grossWalls) ||
        (hasCeiling && length && width && !areaCeiling)) {
      errors.length = 'Controlla lunghezza e larghezza. La superficie calcolata non è valida.';
      areaWalls = 0;
      areaCeiling = 0;
    }
  } else {
    if (hasWalls) areaWalls = validate('manualWalls', manualWalls, 'Inserisci i m² delle pareti.', 'I m² delle pareti devono essere maggiori di zero.');
    if (hasCeiling) areaCeiling = validate('manualCeiling', manualCeiling, 'Inserisci i m² del soffitto.', 'I m² del soffitto devono essere maggiori di zero.');
    if (!Number.isFinite(areaWalls + areaCeiling)) {
      errors.manualWalls = 'Riduci i m² delle pareti. La superficie totale è troppo grande.';
      areaWalls = 0;
      areaCeiling = 0;
    }
  }
  return { areaWalls, areaCeiling, totalArea: areaWalls + areaCeiling, grossWalls, openingsArea, perimeter, errors };
}

export const hasInvalidCustomArea = (extra: ExtraItem) =>
  extra.type === 'per_sqm' && extra.appliedSurface === 'custom' && !isPositiveMeasure(extra.manualArea);

export function getExtraAppliedArea(extra: ExtraItem, areaWalls: number, areaCeiling: number) {
  if (extra.appliedSurface === 'custom') return isPositiveMeasure(extra.manualArea) ? extra.manualArea : 0;
  if (extra.appliedSurface === 'walls') return areaWalls;
  if (extra.appliedSurface === 'ceiling') return areaCeiling;
  return areaWalls + areaCeiling;
}
