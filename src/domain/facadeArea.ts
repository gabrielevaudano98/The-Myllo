/**
 * Exterior surface from façades: base × height, less the openings in m², summed.
 * Only the total is stored (`externalArea`): the façade measures live in the form.
 */
import { parseNumberText } from './numberInput.ts';

export interface FacadeInput { base: string; height: string; openings: string }
export type FacadeField = keyof FacadeInput;
export type FacadeErrors = Partial<Record<FacadeField, string>>;

export interface FacadeResult {
  /** `empty`: nothing typed; `incomplete`: a measure is still missing. */
  kind: 'empty' | 'incomplete' | 'invalid' | 'valid';
  area: number;
  errors: FacadeErrors;
}

export const EMPTY_FACADE: FacadeInput = { base: '', height: '', openings: '' };

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const NOT_A_NUMBER = 'Scrivi un numero, ad esempio 3,50.';

export function facadeArea(input: FacadeInput): FacadeResult {
  const parsed = { base: parseNumberText(input.base), height: parseNumberText(input.height), openings: parseNumberText(input.openings) };
  const errors: FacadeErrors = {};
  (Object.keys(parsed) as FacadeField[]).forEach(field => {
    const value = parsed[field];
    if (value.kind === 'invalid') errors[field] = NOT_A_NUMBER;
    else if (value.kind === 'valid' && field !== 'openings' && value.value <= 0) errors[field] = 'Deve essere più di zero.';
    else if (value.kind === 'valid' && value.value < 0) errors[field] = 'Non può essere negativo.';
  });
  const { base, height, openings } = parsed;
  if (Object.keys(errors).length) return { kind: 'invalid', area: 0, errors };
  if (base.kind !== 'valid' || height.kind !== 'valid') {
    const nothing = base.kind === 'empty' && height.kind === 'empty' && openings.kind === 'empty';
    return { kind: nothing ? 'empty' : 'incomplete', area: 0, errors };
  }
  const gross = base.value * height.value;
  const holes = openings.kind === 'valid' ? openings.value : 0;
  if (holes >= gross) return { kind: 'invalid', area: 0, errors: { openings: 'Le aperture superano la facciata.' } };
  return { kind: 'valid', area: round(gross - holes), errors };
}

/** Sum of the façades. `ready` only when at least one is complete and none needs fixing. */
export function facadesTotal(rows: readonly FacadeInput[]) {
  const results = rows.map(facadeArea);
  const total = round(results.reduce((sum, result) => sum + result.area, 0));
  const ready = results.some(result => result.kind === 'valid') && results.every(result => result.kind === 'valid' || result.kind === 'empty');
  return { results, total, ready };
}
