import test from 'node:test';
import assert from 'node:assert/strict';
import { withDeadline, classifyRemoteError } from '../src/domain/syncRetry.ts';
import { executeSettingsCommand } from '../src/domain/settingsSave.ts';
import { classifyError, errorMessage } from '../src/services/errors.ts';

// #47: slow network, timeout, expired token, quota, retry. No spinner forever, no fake success, input kept.

test('a request that never answers is turned into a transient timeout, not an endless wait', async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 20), error => {
    assert.equal(error.name, 'TimeoutError');
    assert.equal(classifyRemoteError(error).kind, 'transient');
    assert.equal(classifyError(error, true).kind, 'timeout');
    return true;
  });
});

test('a slow but successful request is not cut off, and its own failure is passed through', async () => {
  assert.equal(await withDeadline(new Promise(resolve => setTimeout(() => resolve('ok'), 10)), 200), 'ok');
  await assert.rejects(withDeadline(Promise.reject(Object.assign(new Error('x'), { status: 503 })), 200), { status: 503 });
});

test('expired token (401, JWT expired) is an auth failure for replay and for the UI, with an actionable message', () => {
  assert.equal(classifyRemoteError({ status: 401 }).kind, 'auth');
  assert.equal(classifyRemoteError({ code: 'PGRST301', message: 'JWT expired' }).kind, 'auth');
  assert.equal(classifyError({ status: 401 }, true).kind, 'auth');
  assert.match(errorMessage({ status: 401 }, true), /accedi|sessione/i);
});

test('4xx are permanent (never retried blindly), 5xx and timeouts are retryable', () => {
  for (const status of [400, 403, 404, 409, 422]) assert.equal(classifyRemoteError({ status }).kind, 'permanent');
  for (const status of [500, 502, 503, 504, 408, 429]) assert.equal(classifyRemoteError({ status }).kind, 'transient');
  for (const status of [500, 503, 504]) assert.equal(classifyError({ status }, true).retryable, true);
});

const settings = { name: 'Bottega', email: '' };
const edit = { type: 'edit-fields', edits: { name: 'Nuova' } };

test('full browser storage: save is reported as failed, never saved; a retry succeeds and the input is the same', async () => {
  let full = true;
  const deps = {
    userId: 'u', online: true, scheduleSync: () => {},
    stage: async () => { if (full) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); },
  };
  const failed = await executeSettingsCommand(deps, settings, edit);
  assert.equal(failed.kind, 'failed');
  assert.equal(failed.reason, 'storage-full');
  assert.match(failed.message, /Spazio del dispositivo esaurito/);
  full = false;
  const retried = await executeSettingsCommand(deps, settings, edit);
  assert.equal(retried.kind, 'saved');
  assert.equal(retried.settings.name, 'Nuova');
});

test('a slow local write is awaited: success is only reported after it completed', async () => {
  const order = [];
  const outcome = await executeSettingsCommand({
    userId: 'u', online: true, scheduleSync: () => order.push('sync'),
    stage: () => new Promise(resolve => setTimeout(() => { order.push('written'); resolve(); }, 30)),
  }, settings, edit);
  assert.equal(outcome.kind, 'saved');
  assert.deepEqual(order, ['written', 'sync']);
});

test('a failing sync scheduler downgrades to offline-pending, never throws away the local save', async () => {
  const outcome = await executeSettingsCommand({
    userId: 'u', online: true, stage: async () => {}, scheduleSync: () => { throw new Error('boom'); },
  }, settings, edit);
  assert.deepEqual([outcome.kind, outcome.sync], ['saved', 'offline']);
});
