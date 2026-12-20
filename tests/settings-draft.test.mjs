import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, pruneEdits, createDraftStore } from '../src/domain/settingsDraft.ts';

const base = { name: 'A', address: '', city: '', vat: '', cf: '', email: '', phone: '', website: '', disclaimer: '', savedModules: [] };

test('prune drops unchanged fields', () => {
  assert.deepEqual(pruneEdits(base, { name: 'A', phone: '1' }), { phone: '1' });
});
test('merge keeps modules saved meanwhile and the edited company name', () => {
  const modules = [{ id: 'm', title: 'Clausola', content: 'x' }];
  const merged = applyEdits({ ...base, savedModules: modules }, { name: 'B' });
  assert.equal(merged.name, 'B');
  assert.deepEqual(merged.savedModules, modules);
});
test('drafts are per account and discardable', () => {
  const s = createDraftStore();
  s.set('u1', { name: 'B' });
  assert.deepEqual(s.get('u2'), {});
  assert.deepEqual(s.get('u1'), { name: 'B' });
  s.discard('u1');
  assert.deepEqual(s.get('u1'), {});
  s.set('u1', {});
  assert.deepEqual(s.get('u1'), {});
});
