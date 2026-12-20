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

// #43 second review: 80 m² → pieces → hours, always confirmed when the row is priced.
test('80 m² to pieces and then hours asks each time and proposes a sensible quantity', async () => {
  const { suggestedQty } = await import('../src/domain/workItemUnit.ts');
  const sqm = { id: 's', name: 'Rasatura', price: 12.5, billing: 'per_sqm', qty: 80 };
  const toPieces = decideItemUpdate(sqm, { billing: 'fixed' }, 80);
  assert.equal(toPieces.action, 'confirm');
  assert.equal(toPieces.to, 1, '80 m² do not become 80 pieces');
  const pieces = { ...toPieces.item, qty: 4 };
  const toHours = decideItemUpdate(pieces, { billing: 'per_hour' }, 80);
  assert.equal(toHours.action, 'apply', 'same number, the user sees it in the field');
  assert.equal(toHours.item.qty, 4);
  assert.equal(suggestedQty(pieces, 'per_sqm', 80), 80);
  assert.equal(suggestedQty(pieces, 'per_sqm', 0), 4);
});
test('a fresh unpriced row changes unit without a dialog', () => {
  const fresh = { id: 'f', name: 'Nuova', price: 0, billing: 'per_sqm', qty: 20 };
  const d = decideItemUpdate(fresh, { billing: 'fixed' }, 20);
  assert.equal(d.action, 'apply');
  assert.equal(d.item.qty, 1);
  assert.equal(decideItemUpdate({ ...fresh, qty: 3, billing: 'fixed' }, { billing: 'per_sqm' }, 20).action, 'confirm',
    'a typed quantity is never replaced silently');
});
test('changing the external area updates only linked per-m² rows', async () => {
  const { relinkAreaItems, isLinkedToArea } = await import('../src/domain/workItemUnit.ts');
  const items = [
    { id: 'a', name: 'Facciate', price: 10, billing: 'per_sqm', qty: 80 },
    { id: 'b', name: 'Solo fronte', price: 10, billing: 'per_sqm', qty: 30 },
    { id: 'c', name: 'Ponteggio', price: 500, billing: 'fixed', qty: 80 },
    { id: 'd', name: 'Ore', price: 40, billing: 'per_hour', qty: 8 },
  ];
  const next = relinkAreaItems(items, 80, 95.5);
  assert.deepEqual(next.map(i => i.qty), [95.5, 30, 80, 8]);
  assert.equal(isLinkedToArea(next[0], 95.5), true);
  assert.equal(isLinkedToArea(next[1], 95.5), false);
  // No area yet: rows still on the default quantity follow the first area typed.
  assert.deepEqual(relinkAreaItems([{ ...items[0], qty: 1 }, items[1]], 0, 12).map(i => i.qty), [12, 30]);
});
test('missing values format as empty, zero can be shown', () => {
  assert.equal(formatNumberText(NaN), '');
  assert.equal(formatNumberText(null), '');
  assert.equal(formatNumberText(0, false), '0');
  assert.deepEqual(parseNumberText('12.50'), { kind: 'valid', value: 12.5 });
  assert.deepEqual(parseNumberText('12,50'), { kind: 'valid', value: 12.5 });
});
