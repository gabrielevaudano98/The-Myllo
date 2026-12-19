export type Theme = 'light' | 'dark';
export function readTheme(): Theme {
  try {
    return globalThis.localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
  } catch {
    // Browsers can deny storage in restricted/private contexts.
    return 'light';
  }
}
export function persistTheme(theme: Theme): void {
  try { globalThis.localStorage.setItem('theme', theme); } catch { /* apply theme even without storage */ }
}
export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101e20' : '#103f39');
}
