// Pure unit tests of the pluggable outbox registry (P0-B). Replay behaviour
// with registered operations is covered in tests/offline-platform.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { getOperation, operationKeys, registerOperation, registeredOperationTypes, supportsPayloadVersion, EXTENSION_ACK_STORES } from '../src/services/outbox/registry.ts';

const noop = async () => {};

test('registers an operation and exposes validated, de-duplicated keys', () => {
  registerOperation({ type: 'site.upsert', keys: p => [`site:${p.id}`, `site:${p.id}`], run: noop });
  assert.ok(registeredOperationTypes().includes('site.upsert'));
  assert.deepEqual(operationKeys('site.upsert', { id: 's1' }), ['site:s1']);
  assert.ok(Object.isFrozen(getOperation('site.upsert')));
});

test('malformed payloads and throwing key functions yield null (entry treated as not interpretable)', () => {
  registerOperation({ type: 'site.bad', keys: p => { if (!p.id) throw new Error('no id'); return [p.id === 'empty' ? '' : `site:${p.id}`]; }, run: noop });
  assert.equal(operationKeys('site.bad', {}), null);
  assert.equal(operationKeys('site.bad', { id: 'empty' }), null);
  assert.equal(operationKeys('site.bad', null), null);
  assert.equal(operationKeys('site.bad', 'text'), null);
  registerOperation({ type: 'site.none', keys: () => [], run: noop });
  assert.equal(operationKeys('site.none', { id: 1 }), null);
  assert.equal(operationKeys('never.registered', { id: 1 }), null);
  assert.equal(operationKeys(42, { id: 1 }), null);
});

test('duplicate types are refused: first registration wins', () => {
  const first = { type: 'task.add', keys: () => ['task:1'], run: noop };
  registerOperation(first);
  assert.throws(() => registerOperation({ ...first, run: async () => 'other' }), error => error.code === 'OUTBOX_OPERATION_DUPLICATE');
  assert.equal(getOperation('task.add').run, noop);
});

test('invalid definitions are refused', () => {
  const invalid = [
    null,
    { type: '', keys: () => ['a'], run: noop },
    { type: 'has space', keys: () => ['a'], run: noop },
    { type: '__proto__', keys: () => ['a'], run: noop },
    { type: 'x'.repeat(65), keys: () => ['a'], run: noop },
    { type: 'nokeys', run: noop },
    { type: 'norun', keys: () => ['a'] },
    { type: 'badversion', keys: () => ['a'], run: noop, payloadVersion: 0 },
    { type: 'badversion2', keys: () => ['a'], run: noop, payloadVersion: 1.5 },
    { type: 'corestore', keys: () => ['a'], run: noop, ackStores: ['queue'], onAcknowledged: () => {} },
    { type: 'clients', keys: () => ['a'], run: noop, ackStores: ['clients'], onAcknowledged: () => {} },
    { type: 'noack', keys: () => ['a'], run: noop, ackStores: ['entities'] },
    { type: 'badlabel', keys: () => ['a'], run: noop, label: 'text' },
  ];
  for (const definition of invalid) assert.throws(() => registerOperation(definition), error => error.code === 'OUTBOX_OPERATION_INVALID', JSON.stringify(definition));
  assert.equal(getOperation('__proto__'), undefined);
  assert.equal(getOperation('toString'), undefined);
});

test('extensions may only write the generic v3 stores when acknowledging', () => {
  assert.deepEqual([...EXTENSION_ACK_STORES], ['entities', 'uploads', 'quote_index', 'blobs']);
  registerOperation({ type: 'catalog.ack', keys: () => ['catalogItem:1'], run: noop, ackStores: ['entities', 'blobs'], onAcknowledged: () => {} });
  assert.deepEqual([...getOperation('catalog.ack').ackStores], ['entities', 'blobs']);
});

test('payload versions: absent means 1, newer than registered is not supported', () => {
  registerOperation({ type: 'tpl.v1', keys: () => ['template:1'], run: noop });
  registerOperation({ type: 'tpl.v3', keys: () => ['template:1'], run: noop, payloadVersion: 3 });
  assert.equal(supportsPayloadVersion('tpl.v1', undefined), true);
  assert.equal(supportsPayloadVersion('tpl.v1', 1), true);
  assert.equal(supportsPayloadVersion('tpl.v1', 2), false);
  assert.equal(supportsPayloadVersion('tpl.v3', 3), true);
  assert.equal(supportsPayloadVersion('tpl.v3', 4), false);
  for (const bad of [0, -1, 1.5, '1', null]) assert.equal(supportsPayloadVersion('tpl.v3', bad), false, String(bad));
  assert.equal(supportsPayloadVersion('unknown.type', undefined), false);
});
