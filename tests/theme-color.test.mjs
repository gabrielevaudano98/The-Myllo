import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeColorFor, THEME_COLOR } from '../src/utils/themeColor.ts';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const legacyBlues = ['#0c4a6e', '#0ea5e9', '#0369a1', '#1d4ed8', '#2563eb', '#3b82f6', '#0284c7'];

test('light and dark theme-color match the petrol and dark Myllo tokens', () => {
  const css = read('src/styles/tokens.css');
  // Find a custom property declared in the rule selected by `selector` (e.g. ":root" or "html.dark").
  const token = (selector, name) => {
    const rules = [...css.matchAll(new RegExp(`(?:^|[\\s,}])${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'g'))];
    const hit = rules.map(m => m[1].match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))).find(Boolean);
    assert.ok(hit, `--${name} not found under ${selector}`);
    return hit[1].toLowerCase();
  };
  assert.equal(themeColorFor('light'), token(':root', 'color-brand'));
  assert.equal(themeColorFor('dark'), token('html.dark', 'color-canvas'));
});

test('initial index.html theme-color matches the light token', () => {
  const html = read('index.html');
  const content = html.match(/<meta name="theme-color" content="([^"]+)"/)[1];
  assert.equal(content.toLowerCase(), themeColorFor('light'));
});

test('theme colours never use the old blue values', () => {
  for (const theme of ['light', 'dark']) {
    const color = themeColorFor(theme).toLowerCase();
    assert.match(color, /^#[0-9a-f]{6}$/);
    assert.ok(!legacyBlues.includes(color), `${theme} must not be ${color}`);
  }
  for (const value of Object.values(THEME_COLOR)) {
    assert.ok(!legacyBlues.includes(value.toLowerCase()));
  }
});
