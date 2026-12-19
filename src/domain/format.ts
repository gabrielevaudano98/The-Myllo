/**
 * Shared display formatting for money and quantities (screen and PDF).
 * Formatting only: stored numeric values are never rounded or altered here.
 * Output follows the locale convention, e.g. it "1.234,56 €", fr "1 234,56 €" (narrow no-break space).
 */

export type FormatLocale = string;
export const DEFAULT_LOCALE = 'it-IT';

export const resolveLocale = (locale?: FormatLocale): string => {
  try { return Intl.NumberFormat(locale || DEFAULT_LOCALE).resolvedOptions().locale; } catch { return DEFAULT_LOCALE; }
};

const cache = new Map<string, Intl.NumberFormat>();
const numberFormat = (locale: string, options: Intl.NumberFormatOptions) => {
  const key = locale + JSON.stringify(options);
  let format = cache.get(key);
  if (!format) cache.set(key, format = new Intl.NumberFormat(locale, options));
  return format;
};

/** Money with symbol placed per locale and a (no-break) space between number and symbol. */
export function formatMoney(value: number, locale?: FormatLocale, maxFractionDigits = 2): string {
  const loc = resolveLocale(locale);
  return numberFormat(loc, { style: 'currency', currency: 'EUR', currencyDisplay: 'symbol', useGrouping: 'always' as unknown as boolean, minimumFractionDigits: 2, maximumFractionDigits: Math.max(2, maxFractionDigits) }).format(value);
}

/** Plain localized number (grouping on, up to 3 decimals). */
export function formatNumber(value: number, locale?: FormatLocale, maxFractionDigits = 3): string {
  return numberFormat(resolveLocale(locale), { minimumFractionDigits: 0, maximumFractionDigits: maxFractionDigits, useGrouping: 'always' as unknown as boolean }).format(value);
}

/** Canonical unit symbols, identical in every locale. */
export function unitSymbol(unit: string | undefined): string {
  const code = (unit ?? '').trim().toLowerCase();
  if (['mq', 'm²', 'm2', 'sqm'].includes(code)) return 'm²';
  if (['h', 'ore', 'ora'].includes(code)) return 'h';
  return (unit ?? '').trim();
}

/** "12,25 m²": localized number, a no-break space, then the unit symbol. */
export function formatQuantity(value: number, unit?: string, locale?: FormatLocale): string {
  const symbol = unitSymbol(unit);
  const number = formatNumber(value, locale);
  return symbol ? `${number}\u00a0${symbol}` : number;
}
