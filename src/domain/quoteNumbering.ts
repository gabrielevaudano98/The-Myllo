// How the code of a new quote is written (Impostazioni › Numerazione, migration 0019). Pure.
// The server assigns the codes; the same rules here draw the preview while the person chooses.

export type NumberingLayout = 'number' | 'year_number' | 'number_year' | 'year_month_number';
export type NumberingSeparator = '/' | '-' | '.';
export type NumberingRestart = 'never' | 'year' | 'month';

export interface QuoteNumbering {
  /** Fixed text before the code, e.g. «PREV-». */
  prefix: string;
  layout: NumberingLayout;
  separator: NumberingSeparator;
  /** Digits of the number, filled with zeros: 3 = 015. */
  digits: number;
  restart: NumberingRestart;
  /** The number the next quote takes. */
  next: number;
}

export const NUMBERING_LAYOUTS: readonly { value: NumberingLayout; label: string }[] = [
  { value: 'number', label: 'Solo numero' },
  { value: 'year_number', label: 'Anno e numero' },
  { value: 'number_year', label: 'Numero e anno' },
  { value: 'year_month_number', label: 'Anno, mese e numero' },
];
export const NUMBERING_MAX_NEXT = 999_999_999;
export const PREFIX_MAX = 12;
const PREFIX = /^[A-Za-z0-9][A-Za-z0-9 ./_°-]{0,11}$/;

/** `day`: YYYY-MM-DD, in Italian time. */
export function formatQuoteCode({ prefix, layout, separator, digits }: Omit<QuoteNumbering, 'next' | 'restart'>, number: number, day: string): string {
  const [year, month] = day.split('-');
  const n = String(number).padStart(digits, '0');
  switch (layout) {
    case 'year_number': return `${prefix}${year}${separator}${n}`;
    case 'number_year': return `${prefix}${n}${separator}${year}`;
    // A different sign before the number: «2026/12-15» does not read as a date.
    case 'year_month_number': return `${prefix}${year}${separator}${month}${separator === '-' ? '/' : '-'}${n}`;
    default: return `${prefix}${n}`;
  }
}

/** Starting again from 1 needs a code that tells which year or month it is. */
export const restartOptions = (layout: NumberingLayout): NumberingRestart[] =>
  layout === 'number' ? ['never'] : layout === 'year_month_number' ? ['never', 'year', 'month'] : ['never', 'year'];

/** A code with the year starts again every year, unless the person says otherwise. */
export function withLayout(value: QuoteNumbering, layout: NumberingLayout): QuoteNumbering {
  const allowed = restartOptions(layout);
  const restart = value.layout === 'number' && layout !== 'number' ? 'year' : allowed.includes(value.restart) ? value.restart : allowed.includes('year') ? 'year' : 'never';
  return { ...value, layout, restart };
}

/** The first code of the next period, and when it comes; null when the count never starts again. */
export function nextRestart(value: QuoteNumbering, day: string): { date: string; code: string } | null {
  if (value.restart === 'never') return null;
  const [year, month] = day.split('-').map(Number);
  const first = value.restart === 'year' || month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  return { date: first, code: formatQuoteCode(value, 1, first) };
}

export interface NumberingErrors { prefix?: string; next?: string }
export function numberingErrors({ prefix, next }: Pick<QuoteNumbering, 'prefix' | 'next'>): NumberingErrors {
  const errors: NumberingErrors = {};
  if (prefix && !PREFIX.test(prefix)) {
    errors.prefix = prefix.length > PREFIX_MAX ? `Al massimo ${PREFIX_MAX} caratteri.` : 'Inizia con una lettera senza accento o un numero. Poi puoi usare anche spazi e i segni - / . _ °';
  }
  if (!Number.isInteger(next) || next < 1 || next > NUMBERING_MAX_NEXT) errors.next = 'Scrivi un numero intero da 1 in su.';
  return errors;
}

export const sameNumbering = (a: QuoteNumbering, b: QuoteNumbering) =>
  a.prefix === b.prefix && a.layout === b.layout && a.separator === b.separator && a.digits === b.digits && a.restart === b.restart && Object.is(a.next, b.next);

export const italianDay = (now: Date = new Date()): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(now);

/** Name of a downloaded file: a code may contain signs that a file name cannot. */
export const fileSafeCode = (code: string) => code.replace(/[\\/:*?"<>|]+/g, '-');
