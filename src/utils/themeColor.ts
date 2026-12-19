import type { Theme } from './theme';

/**
 * Browser/system bar colour per theme. Values mirror the Myllo tokens:
 * light → petrol `--pine` (#103f39, same as index.html's initial value),
 * dark → dark `--sheet` (#101e20). Keep in sync with src/index.css.
 */
export const THEME_COLOR: Readonly<Record<Theme, string>> = {
  light: '#103f39',
  dark: '#101e20',
};

export function themeColorFor(theme: Theme): string {
  return THEME_COLOR[theme] ?? THEME_COLOR.light;
}
