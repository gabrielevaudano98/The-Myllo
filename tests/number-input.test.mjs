import assert from 'node:assert/strict';
import test from 'node:test';
import { parseNumberText, resolveEdit, formatNumberText } from '../src/domain/numberInput.ts';
import { decideItemUpdate, qtyError } from '../src/domain/workItemUnit.ts';

test('parses Italian and dot decimals', () => {
  assert.deepEqual(parseNumberText('1,25'), { kind: 'valid', value: 1.25 });
  assert.deepEqual(parseNumberText(' 3.5 '), { kind: 'valid', value: 3.5 });
  assert.deepEqual(parseNumberText('-2'), { kind: 'valid', value: -2 });
  assert.deepEqual(parseNumberText('0'), { kind: 'valid', value: 0 });
});
test('rejects trailing garbage instead of truncating', () => {
  for (const t of ['12abc', '1,2,3', 'abc', '--1', '1e3']) assert.equal(parseNumberText(t).kind, 'invalid', t);
});
test('empty is distinct from zero', () => {
  assert.equal(parseNumberText('').kind, 'empty');
  assert.equal(parseNumberText('0').kind, 'valid');
  assert.deepEqual(resolveEdit(''), {});
  assert.equal(resolveEdit('', { required: true }).error, 'Campo obbligatorio.');
  assert.deepEqual(resolveEdit('', { emptyValue: 0 }), { commit: 0 });
});
test('invalid text does not commit', () => {
  const r = resolveEdit('12abc');
  assert.equal(r.commit, undefined);
  assert.match(r.error, /numero valido/);
});
test('formatting', () => {
  assert.equal(formatNumberText(1.25), '1,25');
  assert.equal(formatNumberText(0), '');
});

const item = { id: 'a', name: 'x', price: 10, billing: 'fixed', qty: 3 };
test('switching to per_sqm asks before overwriting a different qty', () => {
  const d = decideItemUpdate(item, { billing: 'per_sqm' }, 20);
  assert.equal(d.action, 'confirm');
  assert.equal(d.from, 3);
  assert.equal(d.to, 20);
  assert.equal(d.item.qty, 20);
});
test('no confirmation when qty already equals area or unit unchanged', () => {
  assert.equal(decideItemUpdate({ ...item, qty: 20 }, { billing: 'per_sqm' }, 20).action, 'apply');
  const d = decideItemUpdate({ ...item, billing: 'per_sqm', qty: 5 }, { price: 4 }, 20);
  assert.equal(d.action, 'apply');
  assert.equal(d.item.qty, 5);
});
test('negative qty is kept and flagged, never forced to 1', () => {
  const d = decideItemUpdate(item, { qty: -2 }, 20);
  assert.equal(d.action, 'apply');
  assert.equal(d.item.qty, -2);
  assert.match(qtyError(d.item), /negativa/);
  assert.equal(qtyError({ qty: 2 }), undefined);
});
