import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyHistory, recordEdit, undo, redo, canUndo, canRedo, changeKey } from '../src/domain/editHistory.ts';

test('two price edits and a delete undo in reverse order and redo', () => {
  let h = emptyHistory();
  h = recordEdit(h, 'v0', 'a:price', 0);
  h = recordEdit(h, 'v1', 'b:price', 5000);
  h = recordEdit(h, 'v2', null, 10000);
  let r = undo(h, 'v3'); assert.equal(r.snapshot, 'v2'); h = r.state;
  r = undo(h, 'v2'); assert.equal(r.snapshot, 'v1'); h = r.state;
  r = undo(h, 'v1'); assert.equal(r.snapshot, 'v0'); h = r.state;
  assert.equal(canUndo(h), false); assert.equal(undo(h, 'v0'), null);
  r = redo(h, 'v0'); assert.equal(r.snapshot, 'v1'); h = r.state;
  r = redo(h, 'v1'); assert.equal(r.snapshot, 'v2'); h = r.state;
  r = redo(h, 'v2'); assert.equal(r.snapshot, 'v3'); h = r.state;
  assert.equal(canRedo(h), false);
});

test('typing in the same field within 1 s coalesces; a pause or other field does not', () => {
  let h = emptyHistory();
  h = recordEdit(h, 'v0', 'a:price', 0);
  h = recordEdit(h, 'v1', 'a:price', 400);
  h = recordEdit(h, 'v2', 'a:price', 1300);
  assert.equal(h.past.length, 1);
  h = recordEdit(h, 'v3', 'a:price', 2400);
  assert.equal(h.past.length, 2);
  h = recordEdit(h, 'v4', 'a:qty', 2500);
  assert.equal(h.past.length, 3);
  assert.equal(undo(h, 'v5').snapshot, 'v4');
});

test('a new edit clears redo; undo breaks coalescing', () => {
  let h = recordEdit(emptyHistory(), 'v0', 'a:price', 0);
  h = undo(h, 'v1').state;
  assert.equal(canRedo(h), true);
  h = recordEdit(h, 'v0', 'a:price', 100);
  assert.equal(canRedo(h), false);
  h = undo(h, 'v1').state;
  h = recordEdit(h, 'v0', 'a:price', 200);
  assert.equal(h.past.length, 1);
});

test('changeKey identifies a single field edit only', () => {
  const a = [{ id: '1', price: 1, qty: 1 }, { id: '2', price: 2, qty: 1 }];
  assert.equal(changeKey(a, [a[0], { ...a[1], price: 3 }]), '2:price');
  assert.equal(changeKey(a, [{ ...a[0], price: 5 }, { ...a[1], qty: 4 }]), null);
  assert.equal(changeKey(a, [a[0]]), null);
  assert.equal(changeKey(a, [a[1], a[0]]), null);
  assert.equal(changeKey(undefined, a), null);
});
