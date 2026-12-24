import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facadeArea, facadesTotal } from '../src/domain/facadeArea.ts';

const row = (base, height, openings = '') => ({ base, height, openings });

test('a façade is base × height less the openings, with comma or dot', () => {
  assert.equal(facadeArea(row('10', '6')).area, 60);
  assert.equal(facadeArea(row('8,5', '3.2', '4,1')).area, 23.1);
  assert.equal(facadeArea(row(' 3,333 ', '3')).area, 10);
});

test('empty and incomplete rows are not errors and give no area', () => {
  assert.equal(facadeArea(row('', '')).kind, 'empty');
  assert.equal(facadeArea(row('4', '')).kind, 'incomplete');
  assert.equal(facadeArea(row('', '', '2')).kind, 'incomplete');
});

test('invalid values are flagged on their own field', () => {
  assert.ok(facadeArea(row('dieci', '3')).errors.base);
  assert.ok(facadeArea(row('4', '0')).errors.height);
  assert.ok(facadeArea(row('4', '-2')).errors.height);
  assert.ok(facadeArea(row('4', '3', '-1')).errors.openings);
  assert.ok(facadeArea(row('4', '3', '12')).errors.openings);
});

test('the total sums complete façades and waits while one needs attention', () => {
  assert.deepEqual([facadesTotal([row('10', '6'), row('5', '3', '1,5')]).total, facadesTotal([row('10', '6'), row('', '')]).ready], [73.5, true]);
  assert.equal(facadesTotal([row('10', '6'), row('5', '')]).ready, false);
  assert.equal(facadesTotal([row('10', '6'), row('x', '2')]).ready, false);
  assert.equal(facadesTotal([row('', '')]).ready, false);
});
