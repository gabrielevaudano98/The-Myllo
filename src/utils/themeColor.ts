import type { Theme } from './theme';

/**
 * Browser/system bar colour per theme. Values mirror the Myllo tokens:
 * light → petrol `--color-brand` (#0f4a42, same as index.html's initial value),
 * dark → `--color-canvas` (#0e1c1d). Keep in sync with src/styles/tokens.css.
 */
export const THEME_COLOR: Readonly<Record<Theme, string>> = {
  light: '#0f4a42',
  dark: '#0e1c1d',
};

export function themeColorFor(theme: Theme): string {
  return THEME_COLOR[theme] ?? THEME_COLOR.light;
}
