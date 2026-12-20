import { getPreference, setPreference } from '../services/preferences.ts';
import { themeColorFor } from './themeColor.ts';

export type Theme = 'light' | 'dark';
export function readTheme(): Theme {
  return getPreference('theme') === 'dark' ? 'dark' : 'light';
}
export function persistTheme(theme: Theme): void {
  // Storage failure never blocks the in-session theme (kept in memory by the adapter).
  setPreference('theme', theme);
}
export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColorFor(theme));
}
