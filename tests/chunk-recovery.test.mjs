import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError, reloadForNewVersion, reloadAlreadyTried, importWithRetry } from '../src/services/chunkRecovery.ts';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('recognises dynamic import failures from Chromium, Firefox and Safari', () => {
  for (const message of ['Failed to fetch dynamically imported module: /assets/a.js', 'error loading dynamically imported module', 'Importing a module script failed.'])
    assert.equal(isChunkLoadError(new TypeError(message)), true);
  assert.equal(isChunkLoadError(new Error('boom')), false);
});

test('a missing module is retried once and then rejected', async () => {
  let calls = 0;
  await assert.rejects(importWithRetry(() => { calls++; return Promise.reject(new TypeError('Failed to fetch dynamically imported module')); }));
  assert.equal(calls, 2);
});

test('automatic reload happens at most once inside the guard window', () => {
  const store = memory();
  let reloads = 0;
  assert.equal(reloadForNewVersion(() => reloads++, store, 1000), true);
  assert.equal(reloadAlreadyTried(store, 2000), true);
  assert.equal(reloadForNewVersion(() => reloads++, store, 2000), false);
  assert.equal(reloads, 1);
  assert.equal(reloadForNewVersion(() => reloads++, store, 1000 + 61_000), true);
  assert.equal(reloads, 2);
});

test('without session storage the reload still works once per call', () => {
  let reloads = 0;
  assert.equal(reloadForNewVersion(() => reloads++, undefined, 1), true);
  assert.equal(reloads, 1);
});
