/** Pure parsing helpers for numeric text fields (Italian decimals accepted). */

export type NumberParse =
  | { kind: 'empty' }
  | { kind: 'valid'; value: number }
  | { kind: 'invalid'; message: string };

const DECIMAL = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;

export const INVALID_NUMBER_MESSAGE = 'Inserisci un numero valido, ad esempio 12,50.';
export const REQUIRED_NUMBER_MESSAGE = 'Campo obbligatorio.';

export const parseNumberText = (text: string): NumberParse => {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  if (!DECIMAL.test(trimmed)) return { kind: 'invalid', message: INVALID_NUMBER_MESSAGE };
  const value = parseFloat(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? { kind: 'valid', value } : { kind: 'invalid', message: INVALID_NUMBER_MESSAGE };
};

export interface EditResult {
  /** Value to emit to the parent; undefined means "leave the committed value alone". */
  commit?: number;
  error?: string;
}

/** Decide what typing `text` does. Invalid text never changes the committed value. */
export const resolveEdit = (text: string, opts: { required?: boolean; emptyValue?: number } = {}): EditResult => {
  const parsed = parseNumberText(text);
  if (parsed.kind === 'valid') return { commit: parsed.value };
  if (parsed.kind === 'invalid') return { error: parsed.message };
  if (opts.emptyValue !== undefined) return { commit: opts.emptyValue };
  return opts.required ? { error: REQUIRED_NUMBER_MESSAGE } : {};
};

/** Text shown for a stored value. Missing values (NaN, null from a draft) show as empty, never "NaN". */
export const formatNumberText = (value: number, zeroAsEmpty = true): string => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return zeroAsEmpty && value === 0 ? '' : String(value).replace('.', ',');
};
