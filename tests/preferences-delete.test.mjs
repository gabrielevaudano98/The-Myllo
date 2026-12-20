import test from 'node:test';
import assert from 'node:assert/strict';
import { getPreference, setPreference, removePreference, resetPreferenceMemory } from '../src/services/preferences.ts';
import { readTheme, persistTheme } from '../src/utils/theme.ts';
import { deleteQuoteConfirmation } from '../src/domain/deleteConfirmation.ts';

const setStorage = (value) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, value });
for (const broken of ['getItem', 'setItem', 'removeItem']) {
  test(`${broken} throwing does not break preferences`, () => {
    resetPreferenceMemory();
    const s = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    s[broken] = () => { throw new Error('denied'); };
    setStorage(s);
    assert.doesNotThrow(() => { setPreference('theme', 'dark'); getPreference('theme'); removePreference('theme'); });
    assert.equal(readTheme(), 'light');
    setPreference('theme', 'dark');
    if (broken !== 'getItem') return;
    assert.equal(getPreference('theme'), 'dark'); // session memory
  });
}
test('theme changes in session when storage is disabled', () => {
  resetPreferenceMemory();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('off'); } });
  persistTheme('dark');
  assert.equal(readTheme(), 'dark');
});
test('delete confirmation uses visible number, subject and client', () => {
  const q = { id: 'abcdef123', quoteNumber: '2026/7', subject: 'Bagno', date: '', type: 'x', rooms: [], discount: 0, totalCost: 0 };
  const m = deleteQuoteConfirmation(q, 'Rossi').message;
  assert.match(m, /2026\/7/); assert.match(m, /Bagno/); assert.match(m, /Rossi/);
  const d = deleteQuoteConfirmation({ ...q, quoteNumber: undefined }, 'Rossi').message;
  assert.match(d, /#ABCDEF/); assert.match(d, /Bozza senza numero/);
  assert.doesNotMatch(m, /Bozza/);
});
