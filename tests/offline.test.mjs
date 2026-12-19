import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
// The two isolated module instances share this synthetic origin-wide lock manager.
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
globalThis.__mylloTestSession = async () => true;
const calls = [];
globalThis.__mylloTestRemote = (...args) => { calls.push(args); return Promise.resolve(); };
const module = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-remote-db',
    setup(build) {
      build.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const verifyReplaySession = (...args) => globalThis.__mylloTestSession(...args);\n' + ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
          .map(name => `export const ${name} = (...args) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...args);`).join('\n'),
        loader: 'js',
      }));
    },
  }],
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].text).toString('base64');
const offline = await import(moduleUrl);

test('account changes isolate local records and reject stale writes', async () => {
  await offline.setUserScope('user-a');
  await offline.saveClient({ id: 'a', name: 'Client A' }, 'user-a');
  const first = offline.setUserScope('user-b');
  const last = offline.setUserScope('user-a');
  await Promise.all([first, last]);
  assert.equal((await offline.getAllClientsWithQuotes('user-a'))[0].info.name, 'Client A');
  await offline.setUserScope('user-b');
  await assert.rejects(offline.enqueueOperation({ type: 'createClient', payload: {} }, 'user-a'), /OFFLINE_SCOPE_CHANGED/);
  assert.equal(await offline.pendingCount('user-b'), 0);
  assert.deepEqual(await offline.getAllClientsWithQuotes('user-b'), []);
});

test('unknown operations are retained and block dependent operations', async () => {
  await offline.setUserScope('queue-case');
  await offline.enqueueOperation({ type: 'future-operation', payload: { version: 2 } }, 'queue-case');
  await offline.enqueueOperation({ type: 'deleteClient', payload: { clientId: 'old' } }, 'queue-case');
  await offline.processQueue('queue-case');
  assert.equal(await offline.pendingCount('queue-case'), 2);
  assert.deepEqual(await offline.queueStatus('queue-case'), { count: 2, hasUnsupportedOperation: true });
  assert.equal(calls.length, 0);
});

test('saving quote and queue is atomic and latest consecutive quote edits coalesce', async () => {
  await offline.setUserScope('stage-case');
  await offline.saveClient({ id: 'c', name: 'Client' }, 'stage-case');
  await offline.stageQuote('c', { id: 'q', subject: 'Initial' }, 'stage-case');
  await offline.stageQuote('c', { id: 'q', subject: 'Latest' }, 'stage-case');
  const queue = await offline.peekQueue('stage-case');
  assert.equal(queue.length, 1);
  assert.equal(queue[0].value.payload.quote.subject, 'Latest');
  const [client] = await offline.getAllClientsWithQuotes('stage-case');
  assert.equal(client.quotes[0].subject, 'Latest');
  await offline.processQueue('stage-case');
  assert.equal(await offline.pendingCount('stage-case'), 0);
  assert.equal(calls.at(-1)[0], 'updateQuote');
});

test('creating a customer stages the record and upload together', async () => {
  await offline.setUserScope('customer-case');
  await offline.stageClient({ id: 'c', name: 'New customer', pdfLanguage: 'fr' }, 'createClient', 'customer-case');
  const [record] = await offline.getAllClientsWithQuotes('customer-case');
  assert.equal(record.info.pdfLanguage, 'fr');
  const [entry] = await offline.peekQueue('customer-case');
  assert.equal(entry.value.type, 'createClient');
  assert.equal(entry.value.payload.client.id, record.info.id);
});

test('a queued quote receives a number without replacing later local edits', async () => {
  await offline.setUserScope('number-case');
  await offline.stageClient({ id: 'c', name: 'Customer' }, 'createClient', 'number-case');
  await offline.stageNewQuote('c', { id: 'q', subject: 'Initial' }, 'number-case');
  await offline.stageQuote('c', { id: 'q', subject: 'Edited locally' }, 'number-case');
  globalThis.__mylloTestRemote = (...args) => {
    calls.push(args);
    return Promise.resolve(args[0] === 'createQuote' ? { quote_number: 42 } : undefined);
  };
  await offline.processQueue('number-case');
  const [record] = await offline.getAllClientsWithQuotes('number-case');
  assert.equal(record.quotes[0].quoteNumber, '42');
  assert.equal(record.quotes[0].subject, 'Edited locally');
  assert.equal(await offline.pendingCount('number-case'), 0);
});
test('deletions and settings are staged with their queue entries', async () => {
  await offline.setUserScope('staging-test');
  const token = await offline.getSnapshotToken('staging-test');
  await offline.stageClient({ id: 'c', name: 'Client' }, 'createClient', 'staging-test');
  await offline.stageNewQuote('c', { id: 'q' }, 'staging-test');
  await offline.stageDeleteQuote('q', 'staging-test');
  await offline.stageSettings({ companyName: 'Local' }, 'staging-test');
  await offline.stageDeleteClient('c', 'staging-test');
  assert.deepEqual(await offline.getAllClientsWithQuotes('staging-test'), []);
  assert.equal((await offline.getSettings('staging-test')).companyName, 'Local');
  assert.deepEqual((await offline.peekQueue('staging-test')).map(e => e.value.type),
    ['createClient', 'createQuote', 'deleteQuote', 'upsertCompanySettings', 'deleteClient']);
  assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Remote' }, 'staging-test', offline.getSettingsRevision(), token), false);
  await assert.rejects(offline.stageDeleteQuote('q', 'other-user'), /OFFLINE_SCOPE_CHANGED/);
});

test('stale settings fetch cannot replace a newer acknowledged edit', async () => {
  await offline.setUserScope('settings-test');
  const revision = offline.getSettingsRevision();
  const token = await offline.getSnapshotToken('settings-test');
  await offline.stageSettings({ companyName: 'New' }, 'settings-test');
  for (const entry of await offline.peekQueue('settings-test')) await offline.clearQueueItem(entry.key, 'settings-test');
  assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Old' }, 'settings-test', revision, token), false);
  assert.equal((await offline.getSettings('settings-test')).companyName, 'New');
});

test('blocked opens reject and late connections close before a retry', async () => {
  await offline.setUserScope('blocked-case');
  const original = indexedDB.open.bind(indexedDB);
  let request;
  let closed = false;
  indexedDB.open = () => {
    request = {};
    queueMicrotask(() => request.onblocked());
    return request;
  };
  try {
    await assert.rejects(offline.initDB('blocked-case'), /OFFLINE_DB_BLOCKED/);
    request.result = { close() { closed = true; } };
    request.onsuccess();
    assert.equal(closed, true);
  } finally {
    indexedDB.open = original;
  }
  await offline.initDB('blocked-case');
  assert.equal(await offline.pendingCount('blocked-case'), 0);
});

test('version changes invalidate the cached connection and allow reopening', async () => {
  await offline.setUserScope('version-case');
  const original = indexedDB.open.bind(indexedDB);
  let connection;
  indexedDB.open = (...args) => {
    const req = original(...args);
    req.addEventListener('success', () => { connection = req.result; });
    return req;
  };
  try {
    await offline.saveClient({ id: 'c', name: 'Preserved' }, 'version-case');
    const previous = connection;
    previous.onversionchange();
    assert.equal((await offline.getAllClientsWithQuotes('version-case'))[0].info.name, 'Preserved');
    assert.notEqual(connection, previous);
  } finally {
    indexedDB.open = original;
  }
});

test('remote replacement cannot erase a newly staged local change', async () => {
  await offline.setUserScope('remote-race');
  const stale = await offline.getSnapshotToken('remote-race');
  await offline.stageClient({ id: 'local', name: 'Local change' }, 'createClient', 'remote-race');
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race', () => true, stale), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race'))[0].info.name, 'Local change');
  assert.equal(await offline.pendingCount('remote-race'), 1);
  await offline.processQueue('remote-race');
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race', () => true, stale), false);
  const current = await offline.getSnapshotToken('remote-race');
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race', () => false, current), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race')).length, 1);
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race', () => true, current), true);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race')).length, 0);
});

test('temporary open failure retries once concurrently in the same scope without dropping cached work', async () => {
  const scope = 'temporary-open-case';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'preserved', name: 'Synthetic customer' }, 'createClient', scope);
  await offline.stageNewQuote('preserved', { id: 'draft', subject: 'Unsent draft' }, scope);
  const expectedQueue = await offline.peekQueue(scope);
  await offline.setUserScope('temporary-open-other');
  await offline.setUserScope(scope);

  const original = indexedDB.open.bind(indexedDB);
  let opens = 0;
  indexedDB.open = (...args) => {
    if (++opens === 1) {
      const request = { error: new DOMException('Synthetic transient failure', 'UnknownError') };
      queueMicrotask(() => request.onerror());
      return request;
    }
    return original(...args);
  };
  try {
    const failed = await Promise.allSettled([offline.initDB(scope), offline.initDB(scope)]);
    assert.equal(opens, 1, 'concurrent first callers share the failed open');
    assert.equal(failed.every(result => result.status === 'rejected' && result.reason.name === 'UnknownError'), true);

    await Promise.all([offline.initDB(scope), offline.initDB(scope)]);
    assert.equal(opens, 2, 'two retry callers share exactly one replacement connection');
    assert.deepEqual(await offline.peekQueue(scope), expectedQueue);
    const [client] = await offline.getAllClientsWithQuotes(scope);
    assert.equal(client.info.id, 'preserved');
    assert.equal(client.quotes[0].subject, 'Unsent draft');
    assert.equal(opens, 2, 'later operations reuse the new connection');
  } finally {
    indexedDB.open = original;
  }
});

test('a delayed failed opening for a previous scope does not invalidate the current scope connection', async () => {
  await offline.setUserScope('failed-previous-scope');
  const original = indexedDB.open.bind(indexedDB);
  let oldRequest;
  let opens = 0;
  indexedDB.open = (...args) => {
    if (++opens === 1) {
      oldRequest = { error: new DOMException('Synthetic transient failure', 'UnknownError') };
      return oldRequest;
    }
    return original(...args);
  };
  try {
    const old = offline.initDB('failed-previous-scope');
    const rejected = assert.rejects(old, { name: 'UnknownError' });
    // setUserScope changes the active scope synchronously, then waits for the
    // previous request; the new scope can already establish its own connection.
    const switching = offline.setUserScope('current-after-failure');
    await offline.stageClient({ id: 'current', name: 'Current customer' }, 'createClient', 'current-after-failure');
    oldRequest.onerror();
    await Promise.all([switching, rejected]);
    assert.equal(await offline.pendingCount('current-after-failure'), 1);
    assert.equal((await offline.getAllClientsWithQuotes('current-after-failure'))[0].info.id, 'current');
    assert.equal(opens, 2, 'previous-scope failure leaves the current open connection intact');
  } finally {
    indexedDB.open = original;
  }
});


test('expiry and uncertain server identity never clear pending work or confirm an empty queue', async () => {
  const scope = 'expired-session';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'expired', name: 'Synthetic' }, 'createClient', scope);
  const before = calls.length;
  try {
    globalThis.__mylloTestSession = async () => false;
    assert.equal(await offline.processQueue(scope), 'unauthorized');
    assert.equal(await offline.pendingCount(scope), 1);
    assert.equal(calls.length, before);
    assert.deepEqual(offline.getReplayStatus(scope), { state: 'error', lastConfirmedAt: null, reason: 'unauthorized' });
    globalThis.__mylloTestSession = async () => { throw new Error('Synthetic connection failure'); };
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'session');
    assert.equal(calls.length, before);
    globalThis.__mylloTestSession = async () => true;
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.equal(await offline.pendingCount(scope), 0);
    const stamp = offline.getReplayStatus(scope).lastConfirmedAt;
    assert.equal(typeof stamp, 'number');
    globalThis.__mylloTestSession = async () => false;
    assert.equal(await offline.processQueue(scope), 'unauthorized');
    assert.equal(offline.getReplayStatus(scope).lastConfirmedAt, stamp);
    assert.deepEqual(offline.getReplayStatus('another'), { state: 'idle', lastConfirmedAt: null });
  } finally { globalThis.__mylloTestSession = async () => true; }
});

test('unreadable queue remains uncertain, upload failure keeps pending items, retry confirms drain', async () => {
  const scope = 'queue-read-recovery';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'one', name: 'Synthetic' }, 'createClient', scope);
  await offline.stageClient({ id: 'two', name: 'Synthetic' }, 'createClient', scope);
  await offline.setUserScope('other');
  await offline.setUserScope(scope);
  const previous = indexedDB.open.bind(indexedDB);
  const remote = globalThis.__mylloTestRemote;
  try {
    indexedDB.open = () => { throw new DOMException('Synthetic read failure', 'UnknownError'); };
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'queue-read');
    assert.equal(offline.getReplayStatus(scope).lastConfirmedAt, null);
    indexedDB.open = previous;
    assert.equal(await offline.pendingCount(scope), 2);
    globalThis.__mylloTestRemote = async () => { throw new Error('Synthetic write failure'); };
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'remote');
    assert.equal(offline.getReplayStatus(scope).lastConfirmedAt, null);
    assert.equal(await offline.pendingCount(scope), 2);
    globalThis.__mylloTestRemote = remote;
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.equal(await offline.pendingCount(scope), 0);
    assert.ok(offline.getReplayStatus(scope).lastConfirmedAt);
  } finally { indexedDB.open = previous; globalThis.__mylloTestRemote = remote; }
});

test('one same-tab replay and a second tab can coexist without duplicate creates, including work staged during replay', async () => {
  const scope = 'concurrent-replay';
  const second = await import(moduleUrl + '#second-tab');
  await offline.setUserScope(scope);
  await second.setUserScope(scope);
  await offline.stageClient({ id: 'first', name: 'Synthetic' }, 'createClient', scope);
  let entered, release;
  const ready = new Promise(resolve => { entered = resolve; });
  const barrier = new Promise(resolve => { release = resolve; });
  const posted = [];
  const remote = globalThis.__mylloTestRemote;
  let checks = 0;
  globalThis.__mylloTestSession = async () => { checks++; return true; };
  globalThis.__mylloTestRemote = async (type, payload) => {
    posted.push(payload.id);
    if (payload.id === 'first') { entered(); await barrier; }
  };
  try {
    const first = offline.processQueue(scope);
    await ready;
    assert.equal(offline.getReplayStatus(scope).state, 'syncing');
    const again = offline.processQueue(scope);
    assert.equal(again, first);
    const competing = second.processQueue(scope);
    await second.stageClient({ id: 'second', name: 'Synthetic later' }, 'createClient', scope);
    release();
    assert.deepEqual(await Promise.all([first, again, competing]), ['confirmed', 'confirmed', 'confirmed']);
    assert.deepEqual(posted, ['first', 'second']);
    assert.equal(await offline.pendingCount(scope), 0);
    assert.equal(checks, 2, 'each tab verifies identity within the granted lock');
  } finally {
    release();
    globalThis.__mylloTestRemote = remote;
    globalThis.__mylloTestSession = async () => true;
    await second.setUserScope(undefined);
  }
});

test('without origin-wide coordination or network, durable work is retained without upload', async () => {
  const scope = 'no-lock';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'pending', name: 'Synthetic' }, 'createClient', scope);
  const before = calls.length;
  try {
    navigator.locks = undefined;
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'lock-unavailable');
    assert.equal(await offline.pendingCount(scope), 1);
    navigator.locks = fakeLocks;
    navigator.onLine = false;
    assert.equal(await offline.processQueue(scope), 'offline');
    assert.equal(calls.length, before);
    assert.equal(await offline.pendingCount(scope), 1);
  } finally { navigator.locks = fakeLocks; navigator.onLine = true; }
  assert.equal(await offline.processQueue(scope), 'confirmed');
});

test('scope generation invalidates even a return to the same identity during delayed verification', async () => {
  const scope = 'generation-replay';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'pending', name: 'Synthetic' }, 'createClient', scope);
  const before = calls.length;
  let entered, release;
  const ready = new Promise(resolve => { entered = resolve; });
  const barrier = new Promise(resolve => { release = resolve; });
  globalThis.__mylloTestSession = async () => { entered(); await barrier; return true; };
  try {
    const previous = offline.processQueue(scope);
    await ready;
    await offline.setUserScope('switching');
    await offline.setUserScope(scope);
    assert.equal(offline.getReplayStatus(scope).lastConfirmedAt, null);
    release();
    assert.equal(await previous, 'unauthorized');
    assert.equal(calls.length, before);
    assert.equal(await offline.pendingCount(scope), 1);
    assert.equal(offline.getReplayStatus(scope).state, 'idle');
  } finally { release(); globalThis.__mylloTestSession = async () => true; }
});

test('another tab staging and draining after an archive read invalidates stale replacement and settings writes', async () => {
  const scope = 'durable-snapshot-token';
  const second = await import(moduleUrl + '#snapshot-writer');
  await offline.setUserScope(scope);
  await second.setUserScope(scope);
  const token = await offline.getSnapshotToken(scope);
  const revision = offline.getSettingsRevision();
  assert.equal(token, 0);
  try {
    await second.stageClient({ id: 'later', name: 'Preserved remote change' }, 'createClient', scope);
    await second.stageSettings({ companyName: 'Latest settings' }, scope);
    assert.equal(await offline.getSnapshotToken(scope), null, 'pending work forbids new snapshot reads');
    assert.equal(await second.processQueue(scope), 'confirmed');
    assert.equal(await offline.pendingCount(scope), 0);
    assert.equal(await offline.replaceClientsAndQuotes([], scope, () => true, token), false);
    assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Stale' }, scope, revision, token), false);
    assert.equal((await offline.getAllClientsWithQuotes(scope))[0].info.id, 'later');
    assert.equal((await offline.getSettings(scope)).companyName, 'Latest settings');
    const current = await offline.getSnapshotToken(scope);
    assert.ok(current > token);
    // Two remote refreshes started at the same revision cannot apply out of order.
    const snapshot = [{ info: { id: 'later', name: 'New remote snapshot' }, quotes: [] }];
    assert.equal(await second.replaceClientsAndQuotes(snapshot, scope, () => true, current), true);
    assert.equal(await offline.replaceClientsAndQuotes([], scope, () => true, current), false);
    assert.equal(await offline.getSnapshotToken(scope), current + 1);
    const next = current + 1;
    assert.equal(await second.cacheSettingsIfQueueEmpty({ companyName: 'Newer settings snapshot' }, scope, second.getSettingsRevision(), next), true);
    assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Outdated' }, scope, revision, next), false);
    assert.equal(await offline.getSnapshotToken(scope), next + 1);
    assert.equal((await offline.getSettings(scope)).companyName, 'Newer settings snapshot');
  } finally { await second.setUserScope(undefined); }
});

test('scope lease cleanup only invalidates its current owner and prevents a delayed replay after logout', async () => {
  const scope = 'scope-lease';
  const first = offline.acquireUserScope(scope);
  const current = offline.acquireUserScope(scope);
  await Promise.all([first.ready, current.ready]);
  await offline.releaseUserScope(first.generation);
  await offline.stageClient({ id: 'pending', name: 'Synthetic' }, 'createClient', scope);
  let entered, release;
  const ready = new Promise(resolve => { entered = resolve; });
  const barrier = new Promise(resolve => { release = resolve; });
  const before = calls.length;
  globalThis.__mylloTestSession = async () => { entered(); await barrier; return true; };
  try {
    const replay = offline.processQueue(scope);
    await ready;
    await offline.releaseUserScope(current.generation);
    release();
    assert.equal(await replay, 'unauthorized');
    assert.equal(calls.length, before);
    await assert.rejects(offline.pendingCount(scope), /OFFLINE_SCOPE_CHANGED/);
    const next = offline.acquireUserScope(scope);
    await next.ready;
    assert.equal(await offline.pendingCount(scope), 1);
    await offline.releaseUserScope(current.generation);
    assert.equal(await offline.pendingCount(scope), 1);
    await offline.releaseUserScope(next.generation);
  } finally { release(); globalThis.__mylloTestSession = async () => true; }
});
