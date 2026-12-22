// #68: the device side. Queue written by 0.0.3 replayed by the current build; web rollback after
// IndexedDB v3: 0.0.3 cannot open it, 0.0.3 + rollback-0.0.3.1.patch can, without losing anything.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { clusterSkip, startCluster, versions } from './helpers/cluster.mjs';
import { makeDataApi } from './helpers/dataApi.mjs';
import { browser, loadBuild, patchedSources, releaseSkip } from './helpers/builds.mjs';
import { client, EXTENSIONS, PHOTO, quote } from './helpers/data.mjs';
import { renderKillWorker } from '../../scripts/build-sw.mjs';

const skip = clusterSkip || releaseSkip;
const A = 'compat-d';
let cluster, me;
const row = id => cluster.json(`SELECT * FROM public.quotes WHERE id = '${id}'`)[0];
const request = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
/** Read or write the raw database of the account, whatever its version. */
async function raw(store, action) {
  const idb = await request(indexedDB.open(`the_myllo_offline_${A}`));
  try {
    const tx = idb.transaction(store, 'readwrite');
    const out = action(tx.objectStore(store));
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    return { result: out?.result, version: idb.version };
  } finally { idb.close(); }
}

before(() => {
  if (skip) return;
  cluster = startCluster();
  cluster.migrate(...versions());
  me = browser(A);
  me.api = makeDataApi(cluster, () => me.userId);
});
after(() => cluster?.stop());

test('a queue written offline by 0.0.3 is replayed by the current build, nothing lost', { skip }, async () => {
  const old = await loadBuild('0.0.3');
  await old.offline.setUserScope(A);
  await old.offline.initDB(A);
  navigator.onLine = false;
  await old.offline.stageClient(client('c1'), 'createClient', A);
  const draft = quote('q1', { ...EXTENSIONS, rooms: [{ id: 'r1', name: 'Stanza', referencePhotos: [{ id: 'p1', name: 'a.png', dataUrl: PHOTO }] }] });
  await old.offline.stageNewQuote('c1', draft, A);
  await old.offline.stageQuote('c1', { ...draft, subject: 'Modificato offline' }, A);
  await old.offline.stageSettings({ name: 'Impresa sintetica' }, A);
  assert.ok(await old.offline.pendingCount(A) >= 3);
  navigator.onLine = true;
  await old.offline.setUserScope(undefined); // the old tab is closed

  const app = await loadBuild('current');
  await app.offline.setUserScope(A);
  await app.offline.initDB(A);
  assert.equal(await app.offline.processQueue(A, { manual: true }), 'confirmed');
  assert.equal(await app.offline.pendingCount(A), 0);
  assert.equal(row('q1').quote_data.subject, 'Modificato offline');
  assert.equal(row('q1').workspace_id, `ws_${A}`);
  assert.deepEqual(row('q1').quote_data.workSite, EXTENSIONS.workSite);
  const local = (await app.offline.getAllClientsWithQuotes(A))[0].quotes[0];
  assert.equal(local.rooms[0].referencePhotos[0].dataUrl, PHOTO, 'photo bytes still on the device');
  await app.offline.setUserScope(undefined);
});

test('after v3, the 0.0.3 build cannot open the database (rollback floor)', { skip }, async () => {
  assert.equal((await raw('queue', s => s.count())).version, 3);
  const old = await loadBuild('0.0.3');
  await old.offline.setUserScope(A);
  await assert.rejects(old.offline.initDB(A), { name: 'VersionError' });
  await old.offline.setUserScope(undefined);
});

test('0.0.3.1 (patch) opens v3, keeps unknown operations and upload bytes, syncs its own work', { skip }, async () => {
  // Left by 0.0.4: an operation 0.0.3 does not know and a photo waiting for upload, referenced
  // only by the new `uploads` store.
  const unknown = { v: 1, type: 'finalizeQuote', payload: { id: 'x' }, keys: ['revision:x'], ts: 1 };
  await raw('queue', s => s.add(unknown));
  await raw('blobs', s => s.put({ hash: 'blob-upload', dataUrl: PHOTO, size: PHOTO.length }));
  await raw('uploads', s => s.put({ id: 'u1', blobRef: 'blob-upload', status: 'pending', createdAt: 1 }));

  const patched = await loadBuild('0.0.3.1');
  await patched.offline.setUserScope(A);
  await patched.offline.initDB(A); // runs the blob sweep
  await patched.offline.sweepBlobs(A);
  assert.equal((await patched.offline.getAllClientsWithQuotes(A))[0].quotes[0].id, 'q1');
  await patched.offline.stageClient(client('c2'), 'createClient', A);
  await patched.offline.processQueue(A, { manual: true });
  assert.equal(cluster.sql("SELECT count(*) FROM public.clients WHERE id = 'c2'"), '1');
  const queue = (await raw('queue', s => s.getAll())).result;
  assert.deepEqual(queue, [unknown], 'kept byte for byte for the roll forward');
  assert.ok((await raw('blobs', s => s.get('blob-upload'))).result, 'pending upload bytes survive');
  await patched.offline.setUserScope(undefined);
});

test('0.0.3.1 creates the v3 stores itself, so the current build needs no further upgrade', { skip }, async () => {
  const B = `${A}-fresh`;
  me.userId = B;
  const patched = await loadBuild('0.0.3.1');
  await patched.offline.setUserScope(B);
  await patched.offline.initDB(B);
  await patched.offline.setUserScope(undefined);
  const app = await loadBuild('current');
  const idb = await request(indexedDB.open(`the_myllo_offline_${B}`));
  assert.equal(idb.version, app.offline.OFFLINE_DB_VERSION);
  assert.deepEqual([...idb.objectStoreNames].sort(), [...app.offline.OFFLINE_STORES].sort());
  const tx = idb.transaction([...idb.objectStoreNames]);
  assert.deepEqual([...tx.objectStore('uploads').indexNames].sort(), ['by_blob', 'by_status']);
  assert.deepEqual([...tx.objectStore('entities').indexNames].sort(), ['by_kind', 'by_kind_parent']);
  assert.deepEqual([...tx.objectStore('quote_index').indexNames].sort(), ['by_client', 'by_status', 'by_updated']);
  idb.close();
});

test('0.0.3.1 ships the service worker kill switch at /sw.js (0.0.4 installs one)', { skip: releaseSkip }, () => {
  assert.equal(patchedSources().get('public/sw.js'), renderKillWorker());
});
