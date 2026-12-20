import test from 'node:test';
import assert from 'node:assert/strict';
import { readTheme, persistTheme, applyTheme } from '../src/utils/theme.ts';

test('storage unavailable does not stop app startup or theme changes', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new Error('Storage unavailable'); },
  });
  assert.equal(readTheme(), 'light');
  assert.doesNotThrow(() => persistTheme('dark'));
});

test('theme is validated and controls matching browser chrome', () => {
  let stored = 'invalid';
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
  });
  assert.equal(readTheme(), 'light');
  persistTheme('dark');
  assert.equal(readTheme(), 'dark');
  const events = [];
  globalThis.document = {
    documentElement: { classList: { toggle: (...args) => events.push(args) } },
    querySelector: () => ({ setAttribute: (...args) => events.push(args) }),
  };
  applyTheme('dark');
  applyTheme('light');
  assert.deepEqual(events, [
    ['dark', true], ['content', '#0e1c1d'], ['dark', false], ['content', '#0f4a42'],
  ]);
});

test('system preference resolves from the OS and is stored as chosen', async () => {
  const { resolveTheme, readThemePreference } = await import('../src/utils/theme.ts');
  let stored = 'system';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => stored, setItem: (_, v) => { stored = v; } } });
  assert.equal(readThemePreference(), 'system');
  globalThis.matchMedia = () => ({ matches: true });
  assert.equal(resolveTheme('system'), 'dark');
  globalThis.matchMedia = () => ({ matches: false });
  assert.equal(resolveTheme('system'), 'light');
  assert.equal(resolveTheme('dark'), 'dark');
  delete globalThis.matchMedia;
  assert.equal(resolveTheme('system'), 'light');
});
