// Guided start of «I miei prezzi» and what a room takes from the list. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildItem, validateDraft } from '../src/domain/catalog.ts';
import { missingStarters, paintDefault, paintProducts, STARTERS, starterDraft } from '../src/domain/catalogStarter.ts';

const item = (name, priceCents, extra = {}) => buildItem({ name, category: 'tinteggiatura', unit: 'm2', priceCents, ...extra }, { id: name });

test('every starter is a valid entry, once; the generic work is left out', () => {
  assert.equal(new Set(STARTERS.map(s => s.name)).size, STARTERS.length);
  for (const starter of STARTERS) assert.deepEqual(validateDraft(starterDraft(starter, starter.priceCents)), {}, starter.name);
  assert.equal(STARTERS.some(s => s.name === 'Lavorazione'), false);
});

test('entries already in the list, deactivated included, are not proposed again', () => {
  const hidden = { ...item('raschiatura', 500), active: false };
  const names = missingStarters([item('Tinteggiatura', 950), hidden]).map(s => s.name);
  assert.equal(names.includes('Tinteggiatura') || names.includes('Raschiatura'), false);
  assert.equal(names.length, STARTERS.length - 2);
});

test('a room uses the own price and paints, and the common ones without a list', () => {
  const common = paintDefault();
  assert.equal(common.price, 13);
  assert.deepEqual(paintDefault([item('Tinteggiatura', 950)]), { type: common.type, price: 9.5 });
  const list = [item('Lavabile', 700), item('Tinteggiatura', 950), item('Rasatura', 1400, { category: 'rasatura' })];
  assert.deepEqual(paintProducts(list), [{ name: 'Lavabile', price: 7 }]);
  assert.deepEqual(paintDefault(list), { type: 'Lavabile', price: 9.5 });
  assert.deepEqual(paintDefault([{ ...item('Tinteggiatura', 950), active: false }]), common, 'a deactivated price is not used');
});
