// 0.0.4 offline platform (P0-B): IndexedDB v3 generic stores, queue written by
// 0.0.3 replayed after the upgrade, two tabs upgrading, rollback behaviour,
// pluggable outbox operations and the localStore helpers. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, 'fixtures/queue-0.0.3/v2-database.json'), 'utf8'));

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
const tails = new Map();
const fakeLocks = {
  request(name, options, callback) {
    const task = (tails.get(name) || Promise.resolve()).then(() => {
      if (options.signal?.aborted) throw options.signal.reason;
      return callback({ name });
    });
    tails.set(name, task.catch(() => {}));
    return task;
  },
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, locks: fakeLocks }, configurable: true });
globalThis.__platformSession = async () => true;
let calls = [];
globalThis.__platformRemote = (...args) => { calls.push(args); return Promise.resolve(args[0] === 'createQuote' ? { quote_number: 7 } : undefined); };

const REMOTE = ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings', 'restoreClient', 'restoreQuote', 'purgeClient', 'purgeQuote'];
// One bundle = one browser tab running this build (own module state, shared IndexedDB).
async function loadTab() {
  const output = await build({
    stdin: {
      contents: "export * as offline from '../src/services/offline.ts';\nexport * as localStore from '../src/services/localStore.ts';\nexport * as registry from '../src/services/outbox/registry.ts';\n",
      resolveDir: here, loader: 'ts',
    },
    bundle: true, write: false, format: 'esm', logLevel: 'silent',
    plugins: [{
      name: 'stub-remote-db',
      setup(b) {
        b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
        b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: 'export const verifyReplaySession = (...a) => globalThis.__platformSession(...a);\n' +
            REMOTE.map(name => `export const ${name} = (...a) => globalThis.__platformRemote(${JSON.stringify(name)}, ...a);`).join('\n'),
          loader: 'js',
        }));
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
}

const dbName = scope => `the_myllo_offline_${encodeURIComponent(scope)}`;
const request = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

/** Create the database exactly as 0.0.3 did (v2 schema) and fill it from the fixture. */
async function seedV2(scope) {
  const open = indexedDB.open(dbName(scope), 2);
  open.onupgradeneeded = () => {
    const idb = open.result;
    idb.createObjectStore('clients', { keyPath: 'id' });
    idb.createObjectStore('quotes', { keyPath: 'id' }).createIndex('by_client', 'client_id', { unique: false });
    idb.createObjectStore('settings', { keyPath: 'id' });
    idb.createObjectStore('queue', { autoIncrement: true });
    idb.createObjectStore('blobs', { keyPath: 'hash' });
  };
  const idb = await request(open);
  const tx = idb.transaction(['clients', 'quotes', 'settings', 'queue', 'blobs'], 'readwrite');
  for (const [store, rows] of Object.entries(fixture.stores)) for (const row of rows) tx.objectStore(store).put(row);
  for (const entry of fixture.queue) tx.objectStore('queue').add(entry);
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
  return idb;
}

async function rawDump(scope, version) {
  const idb = await request(version === undefined ? indexedDB.open(dbName(scope)) : indexedDB.open(dbName(scope), version));
  const stores = [...idb.objectStoreNames];
  const tx = idb.transaction(stores, 'readonly');
  const dump = { version: idb.version, stores, data: {} };
  for (const name of stores) {
    dump.data[name] = await request(tx.objectStore(name).getAll());
    if (name === 'queue') dump.queueKeys = await request(tx.objectStore(name).getAllKeys());
  }
  idb.close();
  return dump;
}

const tab = await loadTab();
const { offline, localStore, registry } = tab;

test('v3 upgrade from a 0.0.3 database is additive: every store, row and queue entry is kept byte for byte', async () => {
  const scope = 'upgrade-additive';
  (await seedV2(scope)).close();
  const before = await rawDump(scope, 2);
  await offline.setUserScope(scope);
  await offline.initDB(scope);
  await offline.setUserScope(undefined);
  const after = await rawDump(scope);
  assert.equal(after.version, 3);
  assert.equal(offline.OFFLINE_DB_VERSION, 3);
  assert.deepEqual([...after.stores].sort(), [...offline.OFFLINE_STORES].sort());
  for (const name of before.stores) assert.deepEqual(after.data[name], before.data[name], `${name} unchanged`);
  assert.deepEqual(after.queueKeys, before.queueKeys, 'queue keys (order) unchanged');
  // The unknown operation still references its photo: the sweep must keep it.
  assert.ok(after.data.blobs.some(blob => blob.hash === 'h-future-only'));
  // New stores start empty with the declared indexes.
  const idb = await request(indexedDB.open(dbName(scope)));
  const tx = idb.transaction(['entities', 'uploads', 'quote_index'], 'readonly');
  assert.deepEqual(tx.objectStore('entities').keyPath, ['kind', 'id']);
  assert.deepEqual([...tx.objectStore('entities').indexNames].sort(), ['by_kind', 'by_kind_parent']);
  assert.deepEqual([...tx.objectStore('uploads').indexNames].sort(), ['by_blob', 'by_status']);
  assert.deepEqual([...tx.objectStore('quote_index').indexNames].sort(), ['by_client', 'by_status', 'by_updated']);
  idb.close();
});

test('a queue written by 0.0.3 is replayed by this build in order; blocked, unknown and dependent entries are kept', async () => {
  const scope = 'replay-003';
  (await seedV2(scope)).close();
  calls = [];
  await offline.setUserScope(scope);
  // Automatic replay honours the stored backoff of the c3 update.
  const status = await offline.queueStatus(scope);
  assert.equal(status.count, fixture.queue.length);
  assert.equal(status.quarantined, 2, 'unknown type + newer format');
  assert.equal(status.held, 1, 'the q9 edit waits behind the unknown q9 operation');
  assert.equal(status.blocked, 1);
  assert.equal(status.waiting, 1);
  assert.equal(await offline.processQueue(scope, { manual: true }), 'unsupported');
  assert.deepEqual(calls.map(([type, ...args]) => [type, args[0]?.id ?? args[0]]), [
    ['createClient', 'c1'], ['createClient', 'c2'], ['createQuote', 'c2'], ['updateQuote', 'q2'],
    ['deleteQuote', 'q-old'], ['updateClient', 'c3'], ['restoreClient', 'c-trash'], ['purgeQuote', 'q-trash'],
  ]);
  // Photo bytes are restored from the blob store for the upload.
  assert.equal(calls[2][2].rooms[0].referencePhotos[0].dataUrl, 'data:image/png;base64,AAAA');
  const left = await offline.peekQueue(scope, false);
  assert.deepEqual(left.map(entry => entry.value), [fixture.queue[6], fixture.queue[9], fixture.queue[10], fixture.queue[11]], 'kept exactly as written');
  assert.deepEqual(left.map(entry => entry.key), [7, 10, 11, 12]);
  const [client] = (await offline.getAllClientsWithQuotes(scope)).filter(c => c.info.id === 'c2');
  assert.equal(client.quotes[0].quoteNumber, '7');
  await offline.sweepBlobs(scope);
  assert.ok((await rawDump(scope)).data.blobs.some(blob => blob.hash === 'h-future-only'), 'no sweep while the queue holds an entry this build cannot read');
  await offline.setUserScope(undefined);
});

test('two tabs of this build upgrading the same 0.0.3 database at once both open v3 and lose nothing', async () => {
  const scope = 'two-tabs-upgrade';
  (await seedV2(scope)).close();
  const other = await loadTab();
  await Promise.all([offline.setUserScope(scope), other.offline.setUserScope(scope)]);
  const [a, b] = await Promise.all([offline.pendingCount(scope), other.offline.pendingCount(scope)]);
  assert.deepEqual([a, b], [fixture.queue.length, fixture.queue.length]);
  // Both tabs write through the shared upgraded database.
  await offline.stageClient({ id: 'n1', name: 'Scheda A' }, 'createClient', scope);
  await other.offline.stageClient({ id: 'n2', name: 'Scheda B' }, 'createClient', scope);
  assert.equal(await offline.pendingCount(scope), fixture.queue.length + 2);
  await Promise.all([offline.setUserScope(undefined), other.offline.setUserScope(undefined)]);
  const dump = await rawDump(scope);
  assert.equal(dump.version, 3);
  assert.deepEqual(dump.data.queue.slice(0, fixture.queue.length), fixture.queue);
});

test('an open 0.0.3 tab: one that releases on versionchange lets the upgrade through; one that does not blocks it until closed', async () => {
  const polite = 'old-tab-polite';
  const politeDb = await seedV2(polite);
  let released = false;
  politeDb.onversionchange = () => { released = true; politeDb.close(); };
  await offline.setUserScope(polite);
  assert.equal(await offline.pendingCount(polite), fixture.queue.length);
  assert.equal(released, true);
  await offline.setUserScope(undefined);

  const stubborn = 'old-tab-stubborn';
  const legacy = await seedV2(stubborn);
  await offline.setUserScope(stubborn);
  await assert.rejects(offline.pendingCount(stubborn), /OFFLINE_DB_BLOCKED/);
  legacy.close();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(await offline.pendingCount(stubborn), fixture.queue.length, 'retry after closing the other tab');
  await offline.setUserScope(undefined);
  assert.deepEqual((await rawDump(stubborn)).data.queue, fixture.queue);
});

test('rollback: 0.0.3 (v2) cannot open a v3 database but nothing is lost; a newer v4 database still opens with this build', async () => {
  const scope = 'rollback-matrix';
  (await seedV2(scope)).close();
  await offline.setUserScope(scope);
  await offline.initDB(scope);
  await offline.setUserScope(undefined);
  // What a 0.0.3 tab does: open at version 2 → VersionError (shown as "update required").
  await assert.rejects(request(indexedDB.open(dbName(scope), 2)), error => error.name === 'VersionError');
  assert.deepEqual((await rawDump(scope)).data.queue, fixture.queue, 'the failed open changed nothing');

  // A future build adds a store (additive) and an operation this build does not know.
  const up = indexedDB.open(dbName(scope), 4);
  up.onupgradeneeded = () => { up.result.createObjectStore('future_store', { keyPath: 'id' }); };
  const v4 = await request(up);
  const tx = v4.transaction('queue', 'readwrite');
  tx.objectStore('queue').add({ v: 1, type: 'catalog.future', payload: { id: 'k1' }, keys: ['catalogItem:k1'], ts: 1 });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  v4.close();

  calls = [];
  await offline.setUserScope(scope);
  assert.equal(await offline.pendingCount(scope), fixture.queue.length + 1, 'v4 database opened at its own version');
  await offline.stageClient({ id: 'after-rollback', name: 'Scritto dopo il rollback' }, 'createClient', scope);
  await offline.processQueue(scope, { manual: true });
  assert.ok(calls.some(([type, client]) => type === 'createClient' && client.id === 'after-rollback'));
  const left = await offline.peekQueue(scope, false);
  assert.ok(left.some(entry => entry.value.type === 'catalog.future'), 'unknown future operation preserved');
  await offline.setUserScope(undefined);
  const dump = await rawDump(scope);
  assert.equal(dump.version, 4, 'never downgraded');
  assert.ok(dump.stores.includes('future_store'));
});

test('a newer database missing a store this build needs is refused instead of half-opened', async () => {
  const scope = 'rollback-incompatible';
  const open = indexedDB.open(dbName(scope), 5);
  open.onupgradeneeded = () => { open.result.createObjectStore('queue', { autoIncrement: true }); };
  (await request(open)).close();
  await offline.setUserScope(scope);
  await assert.rejects(offline.pendingCount(scope), error => error.name === 'VersionError');
  await offline.setUserScope(undefined);
});

// ---- pluggable operations ----------------------------------------------------
const remoteCatalog = [];
let catalogFailure = null;
let ackFailure = false;
registry.registerOperation({
  type: 'upsertCatalogItem',
  payloadVersion: 2,
  keys: payload => typeof payload?.item?.id === 'string' && payload.item.id ? [localStore.entityKey('catalogItem', payload.item.id)] : null,
  run: async (payload, context) => {
    if (catalogFailure) { const failure = catalogFailure; throw failure; }
    remoteCatalog.push([payload.item.id, payload.item.price, context.userId]);
    return { revision: `rev-${payload.item.price}` };
  },
  ackStores: ['entities'],
  onAcknowledged: (tx, payload, result) => {
    if (ackFailure) throw new Error('ack failed');
    localStore.markEntitySyncedInTx(tx, 'catalogItem', payload.item.id, result.revision);
  },
  record: payload => ({ kind: 'catalogItem', id: payload.item.id }),
  label: payload => payload.item.name,
});
registry.registerOperation({
  type: 'deleteCatalogItem',
  keys: payload => payload?.id ? [localStore.entityKey('catalogItem', payload.id)] : null,
  run: async payload => { remoteCatalog.push(['delete', payload.id]); },
});

test('core operations are registered in the outbox registry, and a duplicate registration is refused', () => {
  for (const type of ['createClient', 'updateQuote', 'purgeQuote', 'upsertCompanySettings']) assert.ok(registry.getOperation(type), type);
  assert.throws(() => registry.registerOperation({ type: 'createQuote', keys: () => ['x'], run: async () => {} }), /already registered/);
});

test('stageEntity writes the entity and its operation atomically; replay runs the extension and acknowledges in one transaction', async () => {
  const scope = 'extension-replay';
  remoteCatalog.length = 0;
  await offline.setUserScope(scope);
  await localStore.stageEntity({ kind: 'catalogItem', id: 'k1', value: { name: 'Idropittura', price: 3 } }, { type: 'upsertCatalogItem', payload: { item: { id: 'k1', name: 'Idropittura', price: 3 } } }, scope);
  const [entry] = await offline.peekQueue(scope, false);
  assert.deepEqual(entry.value.keys, ['catalogItem:k1']);
  assert.equal(entry.value.pv, 2, 'payload revision stamped');
  assert.equal((await localStore.getEntity('catalogItem', 'k1', scope)).value.price, 3);
  assert.equal(await offline.processQueue(scope), 'confirmed');
  assert.deepEqual(remoteCatalog, [['k1', 3, scope]]);
  assert.equal(await offline.pendingCount(scope), 0);
  assert.equal((await localStore.getEntity('catalogItem', 'k1', scope)).synced, 'rev-3');
  // A later edit keeps the synced revision beside the row.
  await localStore.stageEntity({ kind: 'catalogItem', id: 'k1', value: { price: 4 } }, { type: 'upsertCatalogItem', payload: { item: { id: 'k1', price: 4 } } }, scope);
  assert.equal((await localStore.getEntity('catalogItem', 'k1', scope)).synced, 'rev-3');
  await offline.setUserScope(undefined);
});

test('an unregistered or malformed operation is refused by stageEntity and nothing is written', async () => {
  const scope = 'extension-refused';
  await offline.setUserScope(scope);
  await assert.rejects(localStore.stageEntity({ kind: 'catalogItem', id: 'k9', value: {} }, { type: 'notRegistered', payload: { id: 'k9' } }, scope), error => error.code === 'OUTBOX_OPERATION_UNKNOWN');
  await assert.rejects(localStore.stageEntity({ kind: 'catalogItem', id: 'k9', value: {} }, { type: 'upsertCatalogItem', payload: { item: {} } }, scope), error => error.code === 'OUTBOX_OPERATION_UNKNOWN');
  await assert.rejects(localStore.stageEntity({ kind: 'quote', id: 'k9', value: {} }, { type: 'deleteCatalogItem', payload: { id: 'k9' } }, scope), /LOCAL_STORE_KIND_INVALID/);
  assert.equal(await localStore.getEntity('catalogItem', 'k9', scope), null);
  assert.equal(await offline.pendingCount(scope), 0);
  await offline.setUserScope(undefined);
});

test('extension failures use the shared retry policy: transient backs off, permanent blocks, a failed acknowledgement keeps the entry', async () => {
  const scope = 'extension-failures';
  remoteCatalog.length = 0;
  await offline.setUserScope(scope);
  await localStore.stageEntity({ kind: 'catalogItem', id: 'a', value: {} }, { type: 'upsertCatalogItem', payload: { item: { id: 'a', name: 'Voce A', price: 1 } } }, scope);
  catalogFailure = { status: 503, message: 'down' };
  assert.equal(await offline.processQueue(scope), 'error');
  let [entry] = await offline.peekQueue(scope, false);
  assert.equal(entry.value.attempts, 1);
  assert.ok(entry.value.nextAttemptAt > Date.now());
  catalogFailure = { status: 422, code: '22023', message: 'invalid' };
  await offline.processQueue(scope, { manual: true });
  const status = await offline.queueStatus(scope);
  assert.equal(status.blocked, 1);
  assert.equal(status.blockedOperations[0].label, 'Voce A');
  catalogFailure = null;
  ackFailure = true;
  assert.equal(await offline.retryQueueEntry(entry.key, scope), true);
  assert.equal(await offline.processQueue(scope, { manual: true }), 'error');
  assert.deepEqual(remoteCatalog, [['a', 1, scope]], 'sent once');
  [entry] = await offline.peekQueue(scope, false);
  assert.ok(entry, 'entry kept when local acknowledgement fails (resent idempotently later)');
  ackFailure = false;
  assert.equal(await offline.processQueue(scope, { manual: true }), 'confirmed');
  assert.equal(await offline.pendingCount(scope), 0);
  await offline.setUserScope(undefined);
});

test('a conflicting extension edit can be discarded with every later edit of the same record only', async () => {
  const scope = 'extension-discard';
  await offline.setUserScope(scope);
  await offline.enqueueOperation({ type: 'upsertCatalogItem', payload: { item: { id: 'x', price: 1 } } }, scope);
  await offline.enqueueOperation({ type: 'upsertCatalogItem', payload: { item: { id: 'y', price: 1 } } }, scope);
  await offline.enqueueOperation({ type: 'upsertCatalogItem', payload: { item: { id: 'x', price: 2 } } }, scope);
  catalogFailure = { status: 409, code: 'MYLLO_REVISION_CONFLICT', message: 'changed' };
  await offline.processQueue(scope, { manual: true });
  catalogFailure = null;
  const [first] = await offline.peekQueue(scope, false);
  assert.equal(first.value.blocked.code, 'MYLLO_REVISION_CONFLICT');
  assert.equal(await offline.discardConflictingEdit(first.key, scope), true);
  const left = await offline.peekQueue(scope, false);
  assert.deepEqual(left.map(entry => entry.value.payload.item.id), ['y']);
  await offline.setUserScope(undefined);
});

test('a payload revision newer than this build registered is quarantined like an unknown type, with its dependants', async () => {
  const scope = 'extension-newer-payload';
  remoteCatalog.length = 0;
  await offline.setUserScope(scope);
  await offline.enqueueOperation({ v: 1, pv: 3, type: 'upsertCatalogItem', payload: { item: { id: 'z', price: 9 } }, keys: ['catalogItem:z'], ts: 1 }, scope);
  await offline.enqueueOperation({ type: 'deleteCatalogItem', payload: { id: 'z' } }, scope);
  await offline.enqueueOperation({ type: 'deleteCatalogItem', payload: { id: 'other' } }, scope);
  assert.equal(await offline.processQueue(scope), 'unsupported');
  assert.deepEqual(remoteCatalog, [['delete', 'other']]);
  const status = await offline.queueStatus(scope);
  assert.equal(status.quarantined, 1);
  assert.equal(status.held, 1);
  await offline.setUserScope(undefined);
});

test('cacheEntities never overwrites or deletes a row with queued work, including work this build cannot replay', async () => {
  const scope = 'entity-cache';
  await offline.setUserScope(scope);
  assert.equal(await localStore.cacheEntities('template', [{ id: 't1', value: { v: 'server' } }, { id: 't2', value: { v: 'server' } }, { id: 't3', value: { v: 'server' }, parent: 'c1' }], scope, { complete: true }), true);
  assert.deepEqual((await localStore.listEntities('template', scope, { parent: 'c1' })).map(row => row.id), ['t3']);
  await offline.enqueueOperation({ v: 1, type: 'template.future', payload: {}, keys: ['template:t1'], ts: 1 }, scope);
  assert.equal(await localStore.cacheEntities('template', [{ id: 't1', value: { v: 'newer server' } }], scope, { complete: true }), true);
  assert.deepEqual((await localStore.listEntities('template', scope)).map(row => [row.id, row.value.v]), [['t1', 'server']]);
  // An entry without readable keys may touch anything: the cache is not written.
  await offline.enqueueOperation({ v: 9, type: 'mystery', payload: null, ts: 2 }, scope);
  assert.equal(await localStore.cacheEntities('template', [], scope, { complete: true }), false);
  assert.equal((await localStore.listEntities('template', scope)).length, 1);
  await offline.setUserScope(undefined);
});

test('uploads keep their bytes until finished; a sweep never deletes bytes of a pending upload', async () => {
  const scope = 'uploads';
  await offline.setUserScope(scope);
  const upload = await localStore.stageUpload({ id: 'u1', dataUrl: 'data:image/jpeg;base64,ZZZZ', quoteId: 'q1' }, scope);
  assert.equal(upload.status, 'pending');
  await offline.sweepBlobs(scope);
  assert.ok((await rawDump(scope)).data.blobs.some(blob => blob.hash === upload.blobRef));
  const report = await offline.getStorageReport(scope);
  assert.ok(report.classification.localOnly.hashes.includes(upload.blobRef), 'counted as only on this device');
  assert.equal(await localStore.updateUpload('u1', { status: 'failed', attempts: 1 }, scope), true);
  assert.deepEqual((await localStore.listUploads(scope, 'failed')).map(row => row.id), ['u1']);
  await localStore.finishUpload('u1', scope);
  assert.deepEqual(await localStore.listUploads(scope), []);
  assert.ok(!(await rawDump(scope)).data.blobs.some(blob => blob.hash === upload.blobRef), 'unreferenced bytes released');
  await offline.setUserScope(undefined);
});

test('quote_index rows are written and replaced as a rebuildable cache', async () => {
  const scope = 'quote-index';
  await offline.setUserScope(scope);
  await localStore.writeQuoteIndex([{ id: 'q1', clientId: 'c1', updatedAt: 1 }, { id: 'q2', clientId: 'c1', updatedAt: 2 }], scope);
  await localStore.writeQuoteIndex([{ id: 'q3', clientId: 'c2', updatedAt: 3 }], scope, { replace: true });
  assert.deepEqual((await localStore.readQuoteIndex(scope)).map(row => row.id), ['q3']);
  await offline.setUserScope(undefined);
});

test('a v3 database missing generic stores (hand-patched build) is completed by one more additive upgrade', async () => {
  const scope = 'heal-missing-stores';
  const open = indexedDB.open(dbName(scope), 3);
  open.onupgradeneeded = () => {
    const idb = open.result;
    for (const name of ['clients', 'settings']) idb.createObjectStore(name, { keyPath: 'id' });
    idb.createObjectStore('quotes', { keyPath: 'id' }).createIndex('by_client', 'client_id', { unique: false });
    idb.createObjectStore('blobs', { keyPath: 'hash' });
    idb.createObjectStore('queue', { autoIncrement: true }).add({ v: 1, type: 'deleteQuote', payload: { quoteId: 'kept' }, keys: ['quote:kept'], ts: 1 });
  };
  (await request(open)).close();
  await offline.setUserScope(scope);
  assert.equal(await offline.pendingCount(scope), 1);
  await offline.setUserScope(undefined);
  const dump = await rawDump(scope);
  assert.equal(dump.version, 4);
  assert.deepEqual([...dump.stores].sort(), [...offline.OFFLINE_STORES].sort());
  assert.equal(dump.data.queue[0].payload.quoteId, 'kept');
});
