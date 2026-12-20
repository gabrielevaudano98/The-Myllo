import { getPreference, setPreference } from '../services/preferences.ts';
import { themeColorFor } from './themeColor.ts';

export type Theme = 'light' | 'dark';
/** What the user chose: `system` follows the OS and resolves to a Theme. */
export type ThemePreference = Theme | 'system';
export function readThemePreference(): ThemePreference {
  const value = getPreference('theme');
  return value === 'dark' || value === 'system' ? value : 'light';
}
export function persistThemePreference(preference: ThemePreference): void { setPreference('theme', preference); }
export function resolveTheme(preference: ThemePreference): Theme {
  if (preference !== 'system') return preference;
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; }
}
export function readTheme(): Theme {
  return resolveTheme(readThemePreference());
}
export function persistTheme(theme: Theme): void {
  // Storage failure never blocks the in-session theme (kept in memory by the adapter).
  setPreference('theme', theme);
}
export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColorFor(theme));
}
