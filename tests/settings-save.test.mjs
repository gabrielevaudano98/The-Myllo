import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, createSaveGuard, executeSettingsCommand, saveFeedback, upsertTemplate } from '../src/domain/settingsSave.ts';

const base = { name: 'A', address: '', city: '', vat: '', cf: '', email: '', phone: '', website: '', disclaimer: '', savedModules: [] };
const tpl = { id: 't1', title: 'Clausola', content: 'x' };
const deps = (over = {}) => ({ userId: 'u', online: true, stage: async () => {}, scheduleSync: () => {}, ...over });

test('upsert is idempotent by id and replaces content', () => {
  const once = upsertTemplate([], tpl);
  const twice = upsertTemplate(once, tpl);
  assert.equal(twice.length, 1);
  assert.equal(upsertTemplate(twice, { ...tpl, title: 'B' })[0].title, 'B');
});
test('commands keep unrelated fields', () => {
  const s = applyCommand({ ...base, savedModules: [tpl] }, { type: 'edit-fields', edits: { name: 'B' } });
  assert.equal(s.name, 'B'); assert.deepEqual(s.savedModules, [tpl]);
});
test('failed local write never reports success (disk full)', async () => {
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  const out = await executeSettingsCommand(deps({ stage: async () => { throw quota; } }), base, { type: 'upsert-template', template: tpl });
  assert.equal(out.kind, 'failed'); assert.equal(out.reason, 'storage-full');
  assert.equal(saveFeedback(out).tone, 'error');
});
test('offline: saved locally, sync pending, no sync scheduled', async () => {
  let scheduled = 0;
  const out = await executeSettingsCommand(deps({ online: false, scheduleSync: () => { scheduled++; } }), base, { type: 'edit-fields', edits: { name: 'B' } });
  assert.equal(out.kind, 'saved'); assert.equal(out.sync, 'offline'); assert.equal(scheduled, 0);
  assert.match(saveFeedback(out).message, /attesa di connessione/);
});
test('online: sync scheduled only after the write completed', async () => {
  const order = [];
  const out = await executeSettingsCommand(deps({ stage: async () => { await Promise.resolve(); order.push('stage'); }, scheduleSync: () => order.push('sync') }), base, { type: 'edit-fields', edits: { name: 'B' } });
  assert.deepEqual(order, ['stage', 'sync']); assert.equal(out.sync, 'scheduled');
});
test('no session fails without writing', async () => {
  let wrote = false;
  const out = await executeSettingsCommand(deps({ userId: null, stage: async () => { wrote = true; } }), base, { type: 'edit-fields', edits: {} });
  assert.equal(out.kind, 'failed'); assert.equal(wrote, false);
});
test('double click: second save is rejected while one is running, one write only', async () => {
  const guard = createSaveGuard();
  let writes = 0;
  const task = () => executeSettingsCommand(deps({ stage: async () => { writes++; await new Promise(r => setTimeout(r, 10)); } }), base, { type: 'upsert-template', template: tpl });
  const [a, b] = await Promise.all([guard(task), guard(task)]);
  assert.equal(a.kind, 'saved'); assert.equal(b.kind, 'failed'); assert.equal(b.reason, 'busy'); assert.equal(writes, 1);
  assert.equal((await guard(task)).kind, 'saved');
});

test('a Collaboratore cannot save company settings: nothing is written nor reported as saved', async () => {
  let wrote = false;
  const out = await executeSettingsCommand(deps({ allowed: false, stage: async () => { wrote = true; } }), base, { type: 'edit-fields', edits: { name: 'B' } });
  assert.deepEqual([out.kind, out.reason, wrote], ['failed', 'not-allowed', false]);
});
