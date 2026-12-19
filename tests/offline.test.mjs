import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const calls = [];
globalThis.__mylloTestRemote = (...args) => { calls.push(args); return Promise.resolve(); };
const module = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-remote-db',
    setup(build) {
      build.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
          .map(name => `export const ${name} = (...args) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...args);`).join('\n'),
        loader: 'js',
      }));
    },
  }],
});
const offline = await import('data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].text).toString('base64'));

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
  await offline.stageClient({ id: 'c', name: 'Client' }, 'createClient', 'staging-test');
  await offline.stageNewQuote('c', { id: 'q' }, 'staging-test');
  await offline.stageDeleteQuote('q', 'staging-test');
  await offline.stageSettings({ companyName: 'Local' }, 'staging-test');
  await offline.stageDeleteClient('c', 'staging-test');
  assert.deepEqual(await offline.getAllClientsWithQuotes('staging-test'), []);
  assert.equal((await offline.getSettings('staging-test')).companyName, 'Local');
  assert.deepEqual((await offline.peekQueue('staging-test')).map(e => e.value.type),
    ['createClient', 'createQuote', 'deleteQuote', 'upsertCompanySettings', 'deleteClient']);
  assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Remote' }, 'staging-test', offline.getSettingsRevision()), false);
  await assert.rejects(offline.stageDeleteQuote('q', 'other-user'), /OFFLINE_SCOPE_CHANGED/);
});

test('stale settings fetch cannot replace a newer acknowledged edit', async () => {
  await offline.setUserScope('settings-test');
  const revision = offline.getSettingsRevision();
  await offline.stageSettings({ companyName: 'New' }, 'settings-test');
  for (const entry of await offline.peekQueue('settings-test')) await offline.clearQueueItem(entry.key, 'settings-test');
  assert.equal(await offline.cacheSettingsIfQueueEmpty({ companyName: 'Old' }, 'settings-test', revision), false);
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
  await offline.stageClient({ id: 'local', name: 'Local change' }, 'createClient', 'remote-race');
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race'), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race'))[0].info.name, 'Local change');
  assert.equal(await offline.pendingCount('remote-race'), 1);
  await offline.processQueue('remote-race');
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race', () => false), false);
  assert.equal((await offline.getAllClientsWithQuotes('remote-race')).length, 1);
  assert.equal(await offline.replaceClientsAndQuotes([], 'remote-race'), true);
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
