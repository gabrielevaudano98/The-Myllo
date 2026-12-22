import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { serialize } from 'node:v8';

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
  entryPoints: [process.env.OFFLINE_ENTRY || 'src/services/offline.ts'], bundle: true, write: false, format: 'esm',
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

// Instrument every object-store write: bytes = structured-clone size of the value.
const written = { bytes: 0, puts: 0 };
for (const method of ['put', 'add']) {
  const original = IDBObjectStore.prototype[method];
  IDBObjectStore.prototype[method] = function (value, ...rest) {
    written.bytes += serialize(value).length; written.puts++;
    return original.call(this, value, ...rest);
  };
}
const hasBlobs = typeof offline.sweepBlobs === 'function';
const photo = (n, tag = 'p') => ({ id: `${tag}${n}`, name: `${tag}${n}.jpg`, dataUrl: `data:image/jpeg;base64,${(String.fromCharCode(65 + n) + tag).repeat(40000)}` }); // ~80 KB each
const quoteWith = (photos, subject = '') => ({ id: 'q', subject, rooms: [{ id: 'r', referencePhotos: photos }], renderingPhotos: [] });
const rawDb = scope => new Promise((resolve, reject) => {
  const req = indexedDB.open(`the_myllo_offline_${scope}`);
  req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
});
const readAll = async (scope, store) => {
  const db = await rawDb(scope);
  const rows = await new Promise((resolve, reject) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  db.close(); return rows;
};

test('typing 100 characters with ten photos writes metadata, not images (#123)', async () => {
  const scope = 'photo-bench';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  const photos = Array.from({ length: 10 }, (_, n) => photo(n));
  const imageBytes = photos.reduce((n, p) => n + p.dataUrl.length, 0);
  await offline.stageQuote('c', quoteWith(photos), scope);
  written.bytes = 0; written.puts = 0;
  const started = performance.now();
  let subject = '';
  for (let i = 0; i < 100; i++) { subject += 'x'; await offline.stageQuote('c', quoteWith(photos, subject), scope); }
  const ms = performance.now() - started;
  console.log(`BENCH images=${imageBytes}B bytesWritten=${written.bytes} puts=${written.puts} totalMs=${ms.toFixed(0)} perKeystrokeMs=${(ms / 100).toFixed(2)}`);
  if (hasBlobs) assert.ok(written.bytes < imageBytes, 'photo bytes must not be rewritten per keystroke (100 edits write less than one copy of the images)');
  const [client] = await offline.getAllClientsWithQuotes(scope);
  assert.equal(client.quotes[0].subject, subject);
  assert.deepEqual(client.quotes[0].rooms[0].referencePhotos.map(p => p.dataUrl), photos.map(p => p.dataUrl));
  const queue = await offline.peekQueue(scope);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].value.payload.quote.rooms[0].referencePhotos[0].dataUrl, photos[0].dataUrl);
  if (hasBlobs) {
    assert.equal((await readAll(scope, 'blobs')).length, 10);
    const stored = (await readAll(scope, 'quotes'))[0].quote_data;
    assert.equal(stored.rooms[0].referencePhotos[0].dataUrl, undefined);
  }
});

test('photos reopen immediately and removing the last photo collects its blob', { skip: !hasBlobs }, async () => {
  const scope = 'photo-gc';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  const a = photo(1, 'a'), b = photo(2, 'b');
  await offline.stageQuote('c', { ...quoteWith([a, b]), renderingPhotos: [{ id: 'r1', dataUrl: a.dataUrl }] }, scope);
  assert.equal((await readAll(scope, 'blobs')).length, 2, 'identical bytes are stored once');
  await offline.setUserScope('elsewhere'); await offline.setUserScope(scope); // reopen
  assert.equal((await offline.getAllClientsWithQuotes(scope))[0].quotes[0].rooms[0].referencePhotos[1].dataUrl, b.dataUrl);
  await offline.stageQuote('c', { ...quoteWith([a]), renderingPhotos: [{ id: 'r1', dataUrl: a.dataUrl }] }, scope);
  assert.equal((await readAll(scope, 'blobs')).length, 1, 'removed photo b collected, shared a kept');
  await offline.stageQuote('c', quoteWith([]), scope);
  // The queued update still references a? No: coalesced update holds the newest quote, which has none.
  assert.equal((await readAll(scope, 'blobs')).length, 0, 'last photo removed -> blob collected');
});

test('inline legacy photos are read and migrated on the next write', { skip: !hasBlobs }, async () => {
  const scope = 'photo-legacy';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  const legacy = photo(3, 'l');
  const db = await rawDb(scope);
  await new Promise((resolve, reject) => { const tx = db.transaction('quotes', 'readwrite'); tx.objectStore('quotes').put({ id: 'q', client_id: 'c', quote_data: quoteWith([legacy]) }); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  assert.equal((await offline.getAllClientsWithQuotes(scope))[0].quotes[0].rooms[0].referencePhotos[0].dataUrl, legacy.dataUrl);
  await offline.stageQuote('c', quoteWith([legacy], 'edited'), scope);
  const stored = (await readAll(scope, 'quotes'))[0].quote_data;
  assert.equal(stored.rooms[0].referencePhotos[0].dataUrl, undefined);
  assert.equal((await readAll(scope, 'blobs')).length, 1);
  assert.equal((await offline.getAllClientsWithQuotes(scope))[0].quotes[0].rooms[0].referencePhotos[0].dataUrl, legacy.dataUrl);
});

test('crash states: orphan blob is swept, missing blob is tolerated and keeps its reference', { skip: !hasBlobs }, async () => {
  const scope = 'photo-crash';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  const p = photo(4, 'k');
  await offline.stageQuote('c', quoteWith([p]), scope);
  let db = await rawDb(scope);
  await new Promise((resolve, reject) => { const tx = db.transaction('blobs', 'readwrite'); tx.objectStore('blobs').put({ hash: 'orphan', dataUrl: 'data:x' }); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  await offline.sweepBlobs(scope);
  assert.deepEqual((await readAll(scope, 'blobs')).map(b => b.hash).includes('orphan'), false);
  // Quote referencing a blob that is gone.
  db = await rawDb(scope);
  await new Promise((resolve, reject) => { const tx = db.transaction('blobs', 'readwrite'); tx.objectStore('blobs').clear(); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  db.close();
  const [client] = await offline.getAllClientsWithQuotes(scope);
  assert.equal(client.quotes[0].rooms[0].referencePhotos[0].dataUrl, '');
  assert.equal(client.quotes[0].rooms[0].referencePhotos[0].name, p.name);
  // Saving the degraded quote must not drop the dangling reference.
  await offline.stageQuote('c', client.quotes[0], scope);
  const stored = (await readAll(scope, 'quotes'))[0].quote_data;
  assert.ok(stored.rooms[0].referencePhotos[0].blobRef);
});

test('deleting a quote collects blobs only it referenced', { skip: !hasBlobs }, async () => {
  const scope = 'photo-delete';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  await offline.saveQuote('c', quoteWith([photo(5, 'd')]), scope);
  await offline.saveQuote('c', { ...quoteWith([photo(5, 'd'), photo(6, 'e')]), id: 'q2' }, scope);
  assert.equal((await readAll(scope, 'blobs')).length, 2);
  await offline.deleteQuote('q2', scope);
  assert.equal((await readAll(scope, 'blobs')).length, 1, 'shared blob kept for q');
  await offline.deleteQuote('q', scope);
  assert.equal((await readAll(scope, 'blobs')).length, 0);
});

test('storage report and cleanup remove only recoverable blobs (#107)', async () => {
  const mod = offline;
  await mod.setUserScope('u107');
  const photo = (id, dataUrl) => ({ id, name: id, dataUrl });
  const client = { id: 'c1', name: 'C' };
  await mod.saveClient(client, 'u107');
  await mod.saveQuote('c1', { id: 'synced', rooms: [], renderingPhotos: [photo('r', 'data:image/png;base64,SYNCED')] }, 'u107');
  await mod.stageQuote('c1', { id: 'pending', rooms: [{ id: 'room', referencePhotos: [photo('p', 'data:image/png;base64,LOCALONLY')] }], renderingPhotos: [] }, 'u107');
  const before = await mod.getStorageReport('u107');
  assert.equal(before.classification.rebuildable.count, 1);
  assert.equal(before.classification.localOnly.count, 1);
  const done = await mod.cleanupStorage(['orphan', 'rebuildable'], 'u107');
  assert.equal(done.count, 1);
  const after = await mod.getStorageReport('u107');
  assert.equal(after.classification.rebuildable.count, 0);
  assert.equal(after.classification.localOnly.count, 1);
  assert.equal(after.estimate, null);
});

test('a photo already on the private storage keeps its local bytes through saves (#61)', { skip: !hasBlobs }, async () => {
  const scope = 'photo-attachment';
  await offline.setUserScope(scope);
  await offline.saveClient({ id: 'c', name: 'Client' }, scope);
  const linked = { ...photo(3, 's'), attachmentId: '11111111-1111-5111-8111-111111111111' };
  await offline.stageQuote('c', { ...quoteWith([]), renderingPhotos: [linked] }, scope);
  await offline.sweepBlobs(scope);
  assert.equal((await readAll(scope, 'blobs')).length, 1, 'never removed automatically');
  assert.equal((await offline.getAllClientsWithQuotes(scope))[0].quotes[0].renderingPhotos[0].dataUrl, linked.dataUrl);
});
