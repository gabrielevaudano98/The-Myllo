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
// #30 revision probe; tests that need a server copy install their own.
globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
const calls = [];
globalThis.__mylloTestRemote = (...args) => { calls.push(args); return Promise.resolve(); };
const module = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-remote-db',
    setup(build) {
      build.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const verifyReplaySession = (...args) => globalThis.__mylloTestSession(...args);\nexport const getQuoteForRevisionCheck = (...args) => globalThis.__mylloTestProbe(...args);\n' + ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
          .map(name => `export const ${name} = (...args) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...args);`).join('\n'),
        loader: 'js',
      }));
    },
  }],
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].text).toString('base64');
const offline = await import(moduleUrl);
// A remote archive which satisfied the completeness contract (#110).
const complete = clients => ({ complete: true, clients, counts: { clients: clients.length, quotes: clients.reduce((n, c) => n + c.quotes.length, 0) } });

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
  assert.deepEqual(await offline.queueStatus('queue-case'), { count: 2, quarantined: 1, held: 1, blocked: 0, waiting: 0, blockedOperations: [], hasUnsupportedOperation: true, manualSendable: 0, serverWaiting: 0, serverRetryAt: undefined });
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
test('#74 acknowledged numbers are readable for reconciliation and win over a stale editor copy', async () => {
  await offline.setUserScope('number-sync');
  await offline.stageClient({ id: 'c', name: 'Customer' }, 'createClient', 'number-sync');
  await offline.stageNewQuote('c', { id: 'q1', subject: 'First' }, 'number-sync');
  await offline.stageNewQuote('c', { id: 'q2', subject: 'Second' }, 'number-sync');
  assert.deepEqual([...await offline.getQuoteNumbers('number-sync', ['q1', 'q2'])], []);
  let next = 100;
  globalThis.__mylloTestRemote = (...args) => {
    calls.push(args);
    return Promise.resolve(args[0] === 'createQuote' ? { quote_number: next++ } : undefined);
  };
  const events = [];
  const listener = event => events.push(event.detail);
  window.addEventListener('myllo:quote-number', listener);
  // Two replays requested at once (e.g. two lifecycle events) share one pass.
  await Promise.all([offline.processQueue('number-sync'), offline.processQueue('number-sync')]);
  window.removeEventListener('myllo:quote-number', listener);
  assert.equal(calls.filter(c => c[0] === 'createQuote' && ['q1', 'q2'].includes(c[2].id)).length, 2);
  const numbers = await offline.getQuoteNumbers('number-sync', ['q1', 'q2', 'missing']);
  assert.deepEqual([...numbers].sort(), [['q1', '100'], ['q2', '101']]);
  assert.deepEqual(events.map(e => [e.quoteId, e.quoteNumber]), [['q1', '100'], ['q2', '101']]);
  // An editor that opened before the acknowledgement saves without (or with a
  // stale) number: the stored server number is kept, never duplicated/replaced.
  await offline.stageQuote('c', { id: 'q1', subject: 'Edited' }, 'number-sync');
  await offline.stageQuote('c', { id: 'q2', subject: 'Edited', quoteNumber: '100' }, 'number-sync');
  const [record] = await offline.getAllClientsWithQuotes('number-sync');
  assert.deepEqual(record.quotes.map(q => [q.id, q.quoteNumber]).sort(), [['q1', '100'], ['q2', '101']]);
  const queued = (await offline.peekQueue('number-sync')).map(e => e.value.payload.quote);
  assert.deepEqual(queued.map(q => [q.id, q.quoteNumber]).sort(), [['q1', '100'], ['q2', '101']]);
  await assert.rejects(offline.getQuoteNumbers('other-user', ['q1']), /OFFLINE_SCOPE_CHANGED/);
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
  assert.equal(await offline.replaceClientsAndQuotes(complete([]), 'remote-race', () => true, stale), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race'))[0].info.name, 'Local change');
  assert.equal(await offline.pendingCount('remote-race'), 1);
  await offline.processQueue('remote-race');
  assert.equal(await offline.replaceClientsAndQuotes(complete([]), 'remote-race', () => true, stale), false);
  const current = await offline.getSnapshotToken('remote-race');
  assert.equal(await offline.replaceClientsAndQuotes(complete([]), 'remote-race', () => false, current), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race')).length, 1);
  assert.equal(await offline.replaceClientsAndQuotes(complete([]), 'remote-race', () => true, current), true);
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
    // Both independent entries now wait for their backoff (#29): an automatic
    // replay sends nothing, an explicit retry does.
    const sentBefore = calls.length;
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(calls.length, sentBefore);
    assert.equal(await offline.processQueue(scope, { manual: true }), 'confirmed');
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
    assert.equal(await offline.replaceClientsAndQuotes(complete([]), scope, () => true, token), false);
    assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Stale' }, scope, revision, token), false);
    assert.equal((await offline.getAllClientsWithQuotes(scope))[0].info.id, 'later');
    assert.equal((await offline.getSettings(scope)).companyName, 'Latest settings');
    const current = await offline.getSnapshotToken(scope);
    assert.ok(current > token);
    // Two remote refreshes started at the same revision cannot apply out of order.
    const snapshot = [{ info: { id: 'later', name: 'New remote snapshot' }, quotes: [] }];
    assert.equal(await second.replaceClientsAndQuotes(complete(snapshot), scope, () => true, current), true);
    assert.equal(await offline.replaceClientsAndQuotes(complete([]), scope, () => true, current), false);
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

// #101: a build which knows a newer outbox format and one more operation.
// Both builds share this synthetic origin's IndexedDB, as an app update and a
// rollback would.
async function buildNewerOffline() {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const output = await build({
    entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
    plugins: [{
      name: 'newer-build',
      setup(b) {
        b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
        b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: 'export const verifyReplaySession = (...args) => globalThis.__mylloTestSession(...args);\nexport const getQuoteForRevisionCheck = (...args) => globalThis.__mylloTestProbe(...args);\n' + ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
            .map(name => `export const ${name} = (...args) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...args);`).join('\n'),
          loader: 'js',
        }));
        b.onLoad({ filter: /services[\\/]offline\.ts$/ }, async args => {
          let source = await readFile(args.path, 'utf8');
          const edits = [
            ['export const QUEUE_FORMAT_VERSION = 1;', 'export const QUEUE_FORMAT_VERSION = 2;'],
            ["  else if (type === 'deleteClient' ||", "  else if (type === 'renameClient') keys = [client(payload.client?.id)];\n  else if (type === 'deleteClient' ||"],
            ['const coreHandlers: Record<string, CoreHandler> = {', "const coreHandlers: Record<string, CoreHandler> = {\n  renameClient: async (payload, userId) => { await remoteDb.updateClient({ ...payload.client, renamed: true }, userId); },"],
          ];
          for (const [from, to] of edits) {
            assert.ok(source.includes(from), `newer build marker: ${from}`);
            source = source.replace(from, to);
          }
          return { contents: source, loader: 'ts', resolveDir: path.dirname(args.path) };
        });
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
}

test('#101 a newer-format operation survives downgrade, reopen and upgrade and is applied exactly once', async () => {
  const scope = 'format-rollback';
  const newer = await buildNewerOffline();
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  globalThis.__mylloTestRemote = async (type, payload) => { sent.push([type, payload.id ?? payload, payload.renamed === true]); };
  try {
    // The newer build writes an operation unknown to this build.
    await newer.setUserScope(scope);
    await newer.enqueueOperation({ type: 'renameClient', payload: { client: { id: 'c1', name: 'Nome futuro' } } }, scope);
    const [stored] = await newer.peekQueue(scope);
    assert.equal(stored.value.v, 2);
    assert.deepEqual(stored.value.keys, ['client:c1']);
    await newer.setUserScope(undefined);

    // Rollback: the older build keeps it, holds a dependent edit and still
    // replays independent work.
    await offline.setUserScope(scope);
    await offline.stageClient({ id: 'c1', name: 'Modifica dipendente' }, 'updateClient', scope);
    await offline.stageClient({ id: 'c2', name: 'Cliente indipendente' }, 'createClient', scope);
    assert.equal(await offline.processQueue(scope), 'unsupported');
    assert.deepEqual(sent, [['createClient', 'c2', false]]);
    assert.deepEqual(await offline.queueStatus(scope), { count: 2, quarantined: 1, held: 1, blocked: 0, waiting: 0, blockedOperations: [], hasUnsupportedOperation: true, manualSendable: 0, serverWaiting: 0, serverRetryAt: undefined });
    const kept = await offline.peekQueue(scope);
    assert.deepEqual(kept[0].value, stored.value, 'payload, version and dependencies are untouched');
    assert.equal(offline.getReplayStatus(scope).reason, 'unsupported');
    // A later edit of the same quote id never coalesces into a newer-format entry.
    await offline.enqueueOperation({ v: 2, type: 'updateQuote', payload: { quote: { id: 'qf', future: true } }, keys: ['quote:qf'] }, scope);
    await offline.stageQuote('c3', { id: 'qf', subject: 'Locale' }, scope);
    const afterEdit = await offline.peekQueue(scope);
    assert.equal(afterEdit.length, 4);
    assert.equal(afterEdit[2].value.payload.quote.future, true);

    // Reopen the older build: still nothing is lost or sent.
    await offline.setUserScope('format-rollback-other');
    await offline.setUserScope(scope);
    assert.equal(await offline.processQueue(scope), 'unsupported');
    assert.equal(sent.length, 1);
    assert.equal(await offline.pendingCount(scope), 4);
    await offline.setUserScope(undefined);

    // Upgrade: the compatible build applies each entry once, in order.
    await newer.setUserScope(scope);
    assert.equal(await newer.processQueue(scope), 'confirmed');
    assert.equal(await newer.processQueue(scope), 'confirmed');
    assert.deepEqual(sent, [
      ['createClient', 'c2', false],
      ['updateClient', 'c1', true],
      ['updateClient', 'c1', false],
      ['updateQuote', 'qf', false],
      ['updateQuote', 'qf', false],
    ]);
    assert.equal(await newer.pendingCount(scope), 0);
  } finally {
    globalThis.__mylloTestRemote = remote;
    await newer.setUserScope(undefined);
  }
});

test('#110 an interrupted paged read deletes nothing; a complete resume honours a real deletion', async () => {
  const contract = await build({ entryPoints: ['src/services/archiveContract.ts'], bundle: true, write: false, format: 'esm' });
  const { readCompleteList } = await import('data:text/javascript;base64,' + Buffer.from(contract.outputFiles[0].text).toString('base64'));
  const scope = 'paged-archive';
  await offline.setUserScope(scope);
  const rows = Array.from({ length: 101 }, (_, i) => ({ id: `c${String(i).padStart(3, '0')}`, name: `Cliente ${i}` }));
  const toArchive = list => complete(list.map(row => ({ info: row, quotes: [] })));
  let token = await offline.getSnapshotToken(scope);
  assert.equal(await offline.replaceClientsAndQuotes(toArchive(rows), scope, () => true, token), true);
  assert.equal((await offline.getAllClientsWithQuotes(scope)).length, 101);

  const requests = [];
  const pager = (source, { failAt = -1, withCount = true } = {}) => async (from, to) => {
    requests.push([from, to]);
    if (requests.length - 1 === failAt) throw new Error('network interrupted');
    return { data: source.slice(from, to + 1), error: null, count: withCount ? source.length : null };
  };
  // Interrupted second page: the read fails, so nothing reaches the cache.
  await assert.rejects(readCompleteList(pager(rows, { failAt: 1 }), 50), /network interrupted/);
  assert.deepEqual(requests, [[0, 49], [50, 99]]);
  // A response which is not a confirmed complete list is refused before any write.
  token = await offline.getSnapshotToken(scope);
  await assert.rejects(offline.replaceClientsAndQuotes({ clients: rows.slice(0, 50).map(info => ({ info, quotes: [] })) }, scope, () => true, token), /OFFLINE_SNAPSHOT_INCOMPLETE/);
  await assert.rejects(offline.replaceClientsAndQuotes({ ...toArchive(rows.slice(0, 50)), counts: { clients: 101, quotes: 0 } }, scope, () => true, token), /OFFLINE_SNAPSHOT_INCOMPLETE/);
  assert.equal((await offline.getAllClientsWithQuotes(scope)).length, 101, 'last valid copy kept');

  // A missing tail (empty page before the declared count) is not an absence.
  await assert.rejects(readCompleteList(async (from, to) => ({ data: from >= 50 ? [] : rows.slice(from, to + 1), error: null, count: 101 }), 50), /INCOMPLETE:short/);
  // Rows moving between pages (an insertion shifts the offset) restart later.
  let inserted = false;
  await assert.rejects(readCompleteList(async (from, to) => {
    const list = inserted ? [{ id: 'new', name: 'Nuovo' }, ...rows] : rows;
    inserted = true;
    return { data: list.slice(from, to + 1), error: null, count: list.length };
  }, 50), /INCOMPLETE:count-changed/);

  // A full resume reads three pages once each, with no duplicates.
  requests.length = 0;
  const resumed = await readCompleteList(pager(rows), 50);
  assert.deepEqual(requests, [[0, 49], [50, 99], [100, 149]]);
  assert.equal(new Set(resumed.map(row => row.id)).size, 101);
  // Without a server count the end is proven by a short page.
  requests.length = 0;
  assert.equal((await readCompleteList(pager(rows, { withCount: false }), 50)).length, 101);
  assert.equal(requests.length, 3);

  // A genuine remote deletion, in a complete snapshot, is applied locally.
  const afterDeletion = rows.filter(row => row.id !== 'c042');
  const confirmed = await readCompleteList(pager(afterDeletion), 50);
  token = await offline.getSnapshotToken(scope);
  assert.equal(await offline.replaceClientsAndQuotes(toArchive(confirmed), scope, () => true, token), true);
  const local = await offline.getAllClientsWithQuotes(scope);
  assert.equal(local.length, 100);
  assert.ok(!local.some(client => client.info.id === 'c042'));
  await offline.setUserScope(undefined);
});

test('an offline-created English customer keeps its PDF language after reading back (#33)', async () => {
  await offline.setUserScope('lang-case');
  await offline.stageClient({ id: 'en', name: 'Synthetic', pdfLanguage: 'en' }, 'createClient', 'lang-case');
  const [record] = await offline.getAllClientsWithQuotes('lang-case');
  assert.equal(record.info.pdfLanguage, 'en');
  const [entry] = await offline.peekQueue('lang-case');
  assert.equal(entry.value.payload.client.pdfLanguage, 'en');
});

test('#29 remote errors are classified as transient, permanent or expired session', () => {
  const kind = error => offline.classifyRemoteError(error);
  assert.equal(kind(new TypeError('Failed to fetch')).kind, 'transient');
  assert.equal(kind(Object.assign(new Error('aborted'), { name: 'AbortError' })).kind, 'transient');
  assert.equal(kind({ status: 503, message: 'Service unavailable' }).kind, 'transient');
  assert.equal(kind({ status: 429 }).kind, 'transient');
  assert.equal(kind({ code: '08006', message: 'connection failure' }).kind, 'transient');
  assert.equal(kind(new Error('Something unexpected')).kind, 'transient', 'unknown failures are never parked');
  assert.equal(kind({ status: 401 }).kind, 'auth');
  assert.equal(kind({ code: 'PGRST301', message: 'JWT expired' }).kind, 'auth');
  assert.deepEqual(kind({ code: '22P02', message: 'invalid input syntax' }), { kind: 'permanent', reason: 'validation', code: '22P02' });
  assert.deepEqual(kind({ status: 403 }), { kind: 'permanent', reason: 'forbidden', code: '403' });
  assert.equal(kind({ code: 'PGRST116' }).reason, 'not-found');
  assert.equal(kind({ code: '23503' }).reason, 'conflict');
  assert.equal(kind({ status: 400 }).reason, 'validation');
  // Exponential backoff with jitter, capped.
  assert.equal(offline.backoffDelay(1, () => 1), 5000);
  assert.equal(offline.backoffDelay(1, () => 0), 2500);
  assert.equal(offline.backoffDelay(3, () => 1), 20000);
  assert.equal(offline.backoffDelay(50, () => 1), 15 * 60_000);
});

test('#29 a transient failure of A does not stop independent B; dependent C waits in order', async () => {
  const scope = 'independent-replay';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'a', name: 'Cliente A' }, 'createClient', scope);
  await offline.stageClient({ id: 'b', name: 'Cliente B' }, 'createClient', scope);
  await offline.stageClient({ id: 'a', name: 'Cliente A modificato' }, 'updateClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  let failA = true;
  globalThis.__mylloTestRemote = async (type, payload) => {
    sent.push([type, payload.id]);
    if (failA && payload.id === 'a') throw new TypeError('Failed to fetch');
  };
  try {
    const before = Date.now();
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'remote');
    assert.deepEqual(sent, [['createClient', 'a'], ['createClient', 'b']], 'A tried once, B sent, C not sent');
    const queue = await offline.peekQueue(scope);
    assert.deepEqual(queue.map(e => [e.value.type, e.value.payload.client.id]), [['createClient', 'a'], ['updateClient', 'a']]);
    assert.equal(queue[0].value.attempts, 1);
    assert.ok(queue[0].value.nextAttemptAt >= before + 2500 && queue[0].value.nextAttemptAt <= Date.now() + 5000);
    assert.equal(queue[1].value.attempts, undefined, 'the dependent entry is untouched');
    const status = await offline.queueStatus(scope);
    assert.equal(status.waiting, 1);
    assert.equal(status.held, 1);
    // Recovery: A and then C are sent, in order, exactly once.
    failA = false;
    sent.length = 0;
    assert.equal(await offline.processQueue(scope, { manual: true }), 'confirmed');
    assert.deepEqual(sent, [['createClient', 'a'], ['updateClient', 'a']]);
    assert.equal(await offline.pendingCount(scope), 0);
  } finally { globalThis.__mylloTestRemote = remote; }
});

test('#29 automatic replay respects nextAttemptAt and the backoff grows', async () => {
  const scope = 'backoff-replay';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'slow', name: 'Synthetic' }, 'createClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const realNow = Date.now;
  let attempts = 0;
  let fail = true;
  globalThis.__mylloTestRemote = async () => { attempts++; if (fail) throw { status: 503 }; };
  try {
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(attempts, 1);
    const [first] = await offline.peekQueue(scope);
    const due = first.value.nextAttemptAt;
    // Before it is due: nothing is sent.
    Date.now = () => due - 1;
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(attempts, 1);
    // Once due: retried; a second failure doubles the base delay.
    Date.now = () => due + 1;
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(attempts, 2);
    const [second] = await offline.peekQueue(scope);
    assert.equal(second.value.attempts, 2);
    assert.ok(second.value.nextAttemptAt - (due + 1) >= 5000);
    fail = false;
    Date.now = () => second.value.nextAttemptAt;
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.equal(attempts, 3);
    assert.equal(await offline.pendingCount(scope), 0);
  } finally { Date.now = realNow; globalThis.__mylloTestRemote = remote; }
});

test('#29 a permanent rejection is blocked with its reason, holds dependants, and can be retried selectively', async () => {
  const scope = 'blocked-replay';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'bad', name: 'Cliente rifiutato' }, 'createClient', scope);
  await offline.stageClient({ id: 'bad', name: 'Dopo il rifiuto' }, 'updateClient', scope);
  await offline.stageClient({ id: 'good', name: 'Indipendente' }, 'createClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  let reject = true;
  globalThis.__mylloTestRemote = async (type, payload) => {
    sent.push([type, payload.id]);
    if (reject && payload.id === 'bad') throw { code: '22P02', message: 'invalid input syntax' };
  };
  try {
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(offline.getReplayStatus(scope).reason, 'blocked');
    assert.deepEqual(sent, [['createClient', 'bad'], ['createClient', 'good']]);
    const status = await offline.queueStatus(scope);
    assert.equal(status.count, 2);
    assert.equal(status.blocked, 1);
    assert.equal(status.held, 1);
    assert.equal(status.blockedOperations.length, 1);
    const [blocked] = status.blockedOperations;
    assert.equal(blocked.reason, 'validation');
    assert.equal(blocked.type, 'createClient');
    assert.equal(blocked.label, 'Cliente rifiutato');
    // Blocked entries are not retried automatically, not even on a manual sync.
    sent.length = 0;
    assert.equal(await offline.processQueue(scope, { manual: true }), 'error');
    assert.deepEqual(sent, []);
    // Selective retry of that one entry, then its dependant follows in order.
    reject = false;
    assert.equal(await offline.retryQueueEntry(blocked.key, scope), true);
    assert.equal((await offline.queueStatus(scope)).blocked, 0);
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.deepEqual(sent, [['createClient', 'bad'], ['updateClient', 'bad']]);
    assert.equal(await offline.retryQueueEntry(blocked.key, scope), false, 'an acknowledged entry is gone');
  } finally { globalThis.__mylloTestRemote = remote; }
});

test('#29 an expired session stops replay without marking the entry; a coalesced entry is never resurrected', async () => {
  const scope = 'auth-stop';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'x', name: 'Synthetic' }, 'createClient', scope);
  await offline.stageClient({ id: 'y', name: 'Synthetic' }, 'createClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  try {
    globalThis.__mylloTestRemote = async (type, payload) => { sent.push(payload.id); throw { status: 401, message: 'JWT expired' }; };
    assert.equal(await offline.processQueue(scope), 'unauthorized');
    assert.deepEqual(sent, ['x'], 'replay stops at the first expired-session response');
    const queue = await offline.peekQueue(scope);
    assert.equal(queue.length, 2);
    assert.equal(queue[0].value.attempts, undefined);
    assert.equal(queue[0].value.nextAttemptAt, undefined);
    globalThis.__mylloTestRemote = remote;
    assert.equal(await offline.processQueue(scope), 'confirmed');

    // An edit staged while its older version is in flight replaces it; the
    // failure of the older version must not write it back.
    await offline.stageQuote('c', { id: 'q', subject: 'v1' }, scope);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let entered;
    const inFlight = new Promise(resolve => { entered = resolve; });
    globalThis.__mylloTestRemote = async (type, payload) => {
      if (payload.subject === 'v1') { entered(); await gate; throw new TypeError('Failed to fetch'); }
    };
    const replay = offline.processQueue(scope);
    await inFlight;
    await offline.stageQuote('c', { id: 'q', subject: 'v2' }, scope);
    release();
    assert.equal(await replay, 'confirmed');
    assert.equal(await offline.pendingCount(scope), 0);
  } finally { globalThis.__mylloTestRemote = remote; }
});


test('#29 Retry-After accepts valid seconds and HTTP dates only for transient HTTP errors', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const classify = err => offline.classifyRemoteError(err, now);
  assert.deepEqual(classify({ status: 429, response: { headers: new Headers({ 'Retry-After': '60' }) } }),
    { kind: 'transient', code: '429', retryAfterAt: now + 60_000 });
  assert.deepEqual(classify({ status: 503, retryAfter: new Date(now + 90_000).toUTCString() }),
    { kind: 'transient', code: '503', retryAfterAt: now + 90_000 });
  for (const invalid of ['0', '-1', '1.5', 'Infinity', 'tomorrow', '99999999999999999', 'Sun, 20 Dec 2026 11:59:59 GMT']) {
    assert.deepEqual(classify({ status: 429, retryAfter: invalid }), { kind: 'transient', code: '429' }, invalid);
  }
  assert.deepEqual(classify({ status: 401, retryAfter: '60' }), { kind: 'auth', code: '401' });
  assert.deepEqual(classify({ status: 403, retryAfter: '60' }), { kind: 'permanent', reason: 'forbidden', code: '403' });
});

test('#29 server deadlines survive a second tab / manual retry while independent work can proceed', async () => {
  const scope = 'retry-after-multi-tab';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'a', name: 'Synthetic' }, 'createClient', scope);
  await offline.stageClient({ id: 'a', name: 'Changed' }, 'updateClient', scope);
  await offline.stageClient({ id: 'b', name: 'Independent' }, 'createClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const realNow = Date.now;
  const now = 1_800_000_000_000;
  const calls = [];
  let reject = true;
  try {
    Date.now = () => now;
    globalThis.__mylloTestRemote = async (type, payload) => {
      calls.push([type, payload.id]);
      if (reject && payload.id === 'a') throw { status: 429, retryAfter: '1800' };
    };
    assert.equal(await offline.processQueue(scope), 'error');
    assert.deepEqual(calls, [['createClient', 'a'], ['createClient', 'b']]);
    const [queued] = await offline.peekQueue(scope);
    assert.equal(queued.value.retryAfterAt, now + 1_800_000);
    assert.equal(queued.value.nextAttemptAt, queued.value.retryAfterAt, 'valid server wait may exceed 15m local cap');
    assert.deepEqual((await offline.queueStatus(scope)).serverRetryAt, queued.value.retryAfterAt);
    const second = await import('data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].text).toString('base64') + '#retry-after-tab');
    await second.setUserScope(scope);
    Date.now = () => queued.value.retryAfterAt - 1;
    assert.equal(await second.retryQueueEntry(queued.key, scope), false);
    assert.equal(await second.processQueue(scope, { manual: true }), 'error');
    assert.equal(await offline.processQueue(scope), 'error');
    assert.equal(calls.length, 2);
    reject = false;
    Date.now = () => queued.value.retryAfterAt;
    assert.equal(await second.processQueue(scope), 'confirmed');
    assert.deepEqual(calls.slice(2), [['createClient', 'a'], ['updateClient', 'a']]);
    assert.equal(await offline.pendingCount(scope), 0);
  } finally { Date.now = realNow; globalThis.__mylloTestRemote = remote; }
});

test('#29 a newer edit cannot lose an outstanding Retry-After (including an in-flight coalesced edit)', async () => {
  const scope = 'retry-after-quote';
  await offline.setUserScope(scope);
  await offline.stageQuote('c', { id: 'q', subject: 'Initial' }, scope);
  const remote = globalThis.__mylloTestRemote;
  const realNow = Date.now;
  const now = 1_800_000_000_000;
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const inFlight = new Promise(resolve => { entered = resolve; });
  let sends = 0;
  try {
    Date.now = () => now;
    globalThis.__mylloTestRemote = async () => { sends++; entered(); await gate; throw { status: 503, retryAfter: '120' }; };
    const replay = offline.processQueue(scope);
    await inFlight;
    await offline.stageQuote('c', { id: 'q', subject: 'During request' }, scope);
    release();
    assert.equal(await replay, 'error');
    let entries = await offline.peekQueue(scope);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].value.payload.quote.subject, 'During request');
    assert.equal(entries[0].value.retryAfterAt, now + 120_000);
    await offline.stageQuote('c', { id: 'q', subject: 'Latest' }, scope);
    entries = await offline.peekQueue(scope);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].value.retryAfterAt, now + 120_000);
    assert.equal(await offline.processQueue(scope, { manual: true }), 'error');
    assert.equal(sends, 1);
    globalThis.__mylloTestRemote = async (type, quote) => { sends++; assert.equal(quote.subject, 'Latest'); };
    Date.now = () => now + 120_000;
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.equal(sends, 2);
  } finally { release(); Date.now = realNow; globalThis.__mylloTestRemote = remote; }
});

test('#29 persist an already-received Retry-After even when the network drops before the catch', async () => {
  const scope = 'retry-after-disconnect';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'a', name: 'Synthetic' }, 'createClient', scope);
  const remote = globalThis.__mylloTestRemote;
  const realNow = Date.now;
  const now = 1_800_000_000_000;
  let calls = 0;
  try {
    Date.now = () => now;
    globalThis.__mylloTestRemote = async () => { calls++; navigator.onLine = false; throw { status: 429, retryAfter: '60' }; };
    assert.equal(await offline.processQueue(scope), 'offline');
    const [entry] = await offline.peekQueue(scope);
    assert.equal(entry.value.retryAfterAt, now + 60_000);
    navigator.onLine = true;
    assert.equal(await offline.processQueue(scope, { manual: true }), 'error');
    assert.equal(calls, 1);
    Date.now = () => now + 60_000;
    globalThis.__mylloTestRemote = async () => { calls++; };
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.equal(calls, 2);
  } finally { Date.now = realNow; navigator.onLine = true; globalThis.__mylloTestRemote = remote; }
});

test('#29 malformed persisted deadlines do not block entries or hide a valid server wait', async () => {
  const scope = 'retry-after-malformed';
  await offline.setUserScope(scope);
  const now = 1_800_000_000_000;
  const future = now + 60_000;
  const realNow = Date.now;
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  try {
    Date.now = () => now;
    await offline.enqueueOperation({ v: 1, type: 'updateClient', payload: { client: { id: 'a' } }, retryAfterAt: future, nextAttemptAt: NaN }, scope);
    await offline.enqueueOperation({ v: 1, type: 'updateClient', payload: { client: { id: 'b' } }, retryAfterAt: Infinity, nextAttemptAt: 'bad' }, scope);
    await offline.enqueueOperation({ v: 1, type: 'updateClient', payload: { client: { id: 'c' } }, retryAfterAt: 9e15, nextAttemptAt: 9e15 }, scope);
    globalThis.__mylloTestRemote = async (type, payload) => { sent.push(payload.id); };
    assert.equal(await offline.processQueue(scope), 'error');
    assert.deepEqual(sent, ['b', 'c']);
    const status = await offline.queueStatus(scope);
    assert.equal(status.serverRetryAt, future);
    assert.equal(status.serverWaiting, 1);
    assert.equal(await offline.processQueue(scope, { manual: true }), 'error');
    Date.now = () => future;
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.deepEqual(sent, ['b', 'c', 'a']);
  } finally { Date.now = realNow; globalThis.__mylloTestRemote = remote; }
});

test('#55 permission refusals are recognised; a missing identity is not one', async () => {
  const { isPermissionRefusal, permissionNotice } = await import('../src/domain/syncRetry.ts');
  assert.equal(isPermissionRefusal({ status: 403, code: '42501', message: 'new row violates row-level security policy' }), true);
  assert.equal(isPermissionRefusal({ code: '42501', message: 'permission denied for table company_settings' }), true);
  assert.equal(isPermissionRefusal({ status: 403 }), true);
  assert.equal(isPermissionRefusal({ code: '42501', message: 'MYLLO_NOT_AUTHENTICATED' }), false);
  assert.equal(isPermissionRefusal({ status: 401 }), false);
  assert.equal(isPermissionRefusal({ code: '22P02' }), false);
  assert.equal(isPermissionRefusal(new TypeError('Failed to fetch')), false);
  assert.match(permissionNotice('Voce del listino: Rasatura'), /^«Voce del listino: Rasatura» non è stata salvata: il tuo ruolo non lo permette\./);
  assert.match(permissionNotice(), /^Una modifica non è stata salvata/);
});

test('#55 an operation refused for permission is dropped with a notice and does not block the queue', async () => {
  const scope = 'forbidden-replay';
  await offline.setUserScope(scope);
  await offline.stageClient({ id: 'denied', name: 'Cliente negato' }, 'createClient', scope);
  await offline.stageClient({ id: 'denied', name: 'Modifica successiva' }, 'updateClient', scope);
  await offline.stageClient({ id: 'ok', name: 'Indipendente' }, 'createClient', scope);
  // An entry an older build blocked as forbidden: dropped too, not left in the queue forever.
  await offline.enqueueOperation({ type: 'deleteClient', payload: { clientId: 'old' }, v: 1, keys: ['client:old'], blocked: { reason: 'forbidden', at: 1, code: '403' } }, scope);
  const remote = globalThis.__mylloTestRemote;
  const sent = [];
  const notices = [];
  const listen = event => notices.push(event.detail);
  window.addEventListener(offline.SYNC_DROPPED_EVENT, listen);
  globalThis.__mylloTestRemote = async (type, payload) => {
    sent.push([type, payload.id ?? payload]);
    if (payload.id === 'denied') throw { status: 403, code: '42501', message: 'new row violates row-level security policy for table "clients"' };
  };
  try {
    assert.equal(await offline.processQueue(scope), 'confirmed');
    assert.deepEqual(sent, [['createClient', 'denied'], ['createClient', 'ok']]);
    assert.equal(await offline.pendingCount(scope), 0);
    assert.equal(offline.getReplayStatus(scope).state, 'idle');
    assert.deepEqual(notices.map(n => n.type).sort(), ['createClient', 'deleteClient']);
    assert.ok(notices.some(n => n.message === '«Cliente negato» non è stata salvata: il tuo ruolo non lo permette. Chiedi al titolare dell’impresa.'));
  } finally {
    globalThis.__mylloTestRemote = remote;
    window.removeEventListener(offline.SYNC_DROPPED_EVENT, listen);
  }
});
