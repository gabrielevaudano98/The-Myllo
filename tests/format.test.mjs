import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const result = await build({
  entryPoints: [new URL('../src/domain/format.ts', import.meta.url).pathname],
  bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
});
const { formatMoney, formatQuantity, formatNumber } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
// Normalise narrow/no-break spaces (FR thousands separator, number-symbol gap).
const norm = text => text.replace(/[\u00a0\u202f]/g, ' ');

test('IT money and quantities use dot thousands, comma decimals and symbol after a space', () => {
  assert.equal(norm(formatMoney(1234.56, 'it')), '1.234,56 €');
  assert.equal(norm(formatMoney(0.05, 'it')), '0,05 €');
  assert.equal(norm(formatQuantity(12.25, 'mq', 'it')), '12,25 m²');
  assert.equal(norm(formatQuantity(3, 'h', 'it')), '3 h');
});

test('FR money and quantities use space thousands, comma decimals and symbol after a space', () => {
  assert.equal(norm(formatMoney(1234.56, 'fr')), '1 234,56 €');
  assert.equal(norm(formatMoney(0.05, 'fr')), '0,05 €');
  assert.equal(norm(formatQuantity(12.25, 'sqm', 'fr')), '12,25 m²');
  assert.ok(formatMoney(1234.56, 'fr').includes('\u202f'), 'FR uses narrow no-break space');
});

test('formatting never alters the stored value and the unit is locale independent', () => {
  const stored = 12.256;
  formatQuantity(stored, 'm²', 'it');
  assert.equal(stored, 12.256);
  assert.equal(norm(formatQuantity(12.25, 'm²', 'en')), '12.25 m²');
  assert.equal(norm(formatNumber(1234567.5, 'it')), '1.234.567,5');
});
