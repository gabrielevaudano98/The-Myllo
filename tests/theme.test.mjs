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
    ['dark', true], ['content', '#101e20'], ['dark', false], ['content', '#103f39'],
  ]);
});
