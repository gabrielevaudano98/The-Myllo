import test from 'node:test';
import assert from 'node:assert/strict';
import { roomDraftKey, saveRoomDraft, loadRoomDraft, discardRoomDraft, createDraftWriter } from '../src/services/roomDrafts.ts';

const mem = () => { const m = new Map(); return { m, get: async k => m.get(k), put: async d => { m.set(d.key, d); }, delete: async k => { m.delete(k); } }; };
const room = n => ({ id: 'r1', name: n });

test('key includes user, quote and room or new', () => {
  assert.notEqual(roomDraftKey('u1', 'q', null), roomDraftKey('u2', 'q', null));
  assert.notEqual(roomDraftKey('u', 'q1', 'r'), roomDraftKey('u', 'q2', 'r'));
  assert.equal(roomDraftKey('u', 'q', undefined), roomDraftKey('u', 'q', 'new'));
});

test('draft is per account and discarded', async () => {
  const s = mem();
  await saveRoomDraft(s, 'u1', 'q', null, room('Cucina'), 5);
  assert.equal((await loadRoomDraft(s, 'u1', 'q', null)).room.name, 'Cucina');
  assert.equal(await loadRoomDraft(s, 'u2', 'q', null), null);
  await discardRoomDraft(s, 'u1', 'q', null);
  assert.equal(await loadRoomDraft(s, 'u1', 'q', null), null);
});

test('writer debounces to latest snapshot', async () => {
  const s = mem(); let fn, cleared = 0, sets = 0;
  const w = createDraftWriter(s, 'u', 'q', null, 800, { set: f => { fn = f; sets++; return 1; }, clear: () => { cleared++; } });
  w.schedule(room('a')); w.schedule(room('b')); w.schedule(room('c'));
  assert.equal(sets, 1); assert.equal(s.m.size, 0);
  fn(); await new Promise(r => setImmediate(r));
  assert.equal((await loadRoomDraft(s, 'u', 'q', null)).room.name, 'c');
});

test('cancel prevents a late write after save', async () => {
  const s = mem(); let fn;
  const w = createDraftWriter(s, 'u', 'q', null, 800, { set: f => { fn = f; return 1; }, clear: () => {} });
  w.schedule(room('a')); w.cancel(); await w.flush();
  assert.equal(s.m.size, 0);
});
