// Client upload queue on the IndexedDB `uploads` store: network loss, resume,
// server without storage. fake-indexeddb, synthetic bytes, no canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const output = await build({
  stdin: {
    contents: "export * from '../src/services/offline.ts';\nexport * from '../src/services/attachments/queue.ts';\nexport * from '../src/services/attachments/urls.ts';\nexport * from '../src/services/attachments/upload.ts';\n",
    resolveDir: dirname(fileURLToPath(import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^(\.\/db|\.\.\/auth)$/ }, args => ({ path: args.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: args.path === '../auth' ? 'export const getAccessToken = async () => null;' : 'export {};', loader: 'js' }));
    },
  }],
});
const app = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));

const content = Buffer.from('synthetic-photo');
const prepared = { dataUrl: `data:image/jpeg;base64,${content.toString('base64')}`, mime: 'image/jpeg', bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') };
const prepare = async () => prepared;

/** A server with switchable failures; records the objects it received. */
function server(mode = {}) {
  const calls = [];
  const stored = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const deps = {
    getToken: async () => 'synthetic-token',
    fetch: async (url, init) => {
      if (url === '/api/attachments') {
        const body = JSON.parse(init.body);
        calls.push(body.op);
        if (mode.offline) throw new TypeError('offline');
        if (mode.api) return json({ code: mode.api[1], error: 'x' }, mode.api[0]);
        if (body.op === 'upload') return json({ status: 'pending', upload: { url: 'https://store.example.invalid/put', method: 'PUT', headers: { 'Content-Type': body.mime } } });
        if (body.op === 'url') return json({ url: `https://store.example.invalid/get/${calls.length}`, expiresIn: 300 });
        return json({ status: 'ready' });
      }
      calls.push('PUT');
      if (mode.dropPut) throw new TypeError('connection lost');
      stored.push(Buffer.from(await init.body.arrayBuffer()));
      return new Response(null, { status: 200 });
    },
  };
  return { deps, calls, stored, mode };
}

let n = 0;
async function scope() {
  const user = `upload-user-${++n}`;
  await app.setUserScope(user);
  app.resetAttachmentsAvailability();
  return user;
}
const enqueue = (user) => app.enqueueAttachment({ kind: 'reference', quoteId: 'q1' }, new Blob([content]), user, prepare);

test('a connection lost during the PUT keeps the bytes and resumes after reopening', async () => {
  const user = await scope();
  const record = await enqueue(user);
  const remote = server({ dropPut: true });
  assert.deepEqual(await app.processUploads(user, { deps: remote.deps }), { uploaded: 0, remaining: 1, stopped: 'NETWORK' });
  const [waiting] = await app.listAttachmentUploads(user);
  assert.equal(waiting.status, 'pending');
  assert.equal(waiting.attempts, 0);
  assert.equal(await app.readUploadData(record, user), prepared.dataUrl);

  // Another session of the app (scope reopened), network back.
  await app.setUserScope('someone-else');
  await app.setUserScope(user);
  remote.mode.dropPut = false;
  const linked = [];
  assert.deepEqual(await app.processUploads(user, { deps: remote.deps, onUploaded: item => { linked.push(item.id); } }), { uploaded: 1, remaining: 0 });
  assert.deepEqual(remote.stored, [content]);
  assert.deepEqual(linked, [record.id]);
  assert.deepEqual(remote.calls.slice(-3), ['upload', 'PUT', 'complete']);
  assert.equal(await app.readUploadData(record, user), null, 'confirmed and unreferenced bytes are released');
});

test('an upload left "uploading" by a closed tab is retried; a failing link keeps the record', async () => {
  const user = await scope();
  const record = await enqueue(user);
  await app.withOfflineTransaction(user, ['uploads'], 'readwrite', tx => { tx.objectStore('uploads').put({ ...record, status: 'uploading' }); });
  const remote = server();
  await app.processUploads(user, { deps: remote.deps, onUploaded: () => { throw new Error('save failed'); } });
  assert.equal((await app.listAttachmentUploads(user)).length, 1);
  assert.equal(await app.readUploadData(record, user), prepared.dataUrl);
});

test('server without storage: photos stay local and the feature is switched off for a while', async () => {
  const user = await scope();
  const record = await enqueue(user);
  await enqueue(user);
  const remote = server({ api: [503, 'NOT_CONFIGURED'] });
  assert.equal((await app.processUploads(user, { deps: remote.deps })).stopped, 'NOT_CONFIGURED');
  assert.equal(app.attachmentsAvailable(), false);
  await app.processUploads(user, { deps: remote.deps });
  assert.equal(remote.calls.length, 1, 'no further requests while off');
  assert.equal((await app.listAttachmentUploads(user)).filter(item => item.status === 'pending').length, 2);
  assert.equal(await app.readUploadData(record, user), prepared.dataUrl);
});

test('a permanent refusal is shown as failed; a temporary one backs off and is tried later', async () => {
  const user = await scope();
  await enqueue(user);
  const remote = server({ api: [409, 'QUOTA_EXCEEDED'] });
  await app.processUploads(user, { deps: remote.deps });
  let [item] = await app.listAttachmentUploads(user);
  assert.equal(item.status, 'failed');
  await app.retryUpload(item.id, user);
  remote.mode.api = [404, 'PARENT_NOT_FOUND']; // quote not synchronized yet
  let clock = 1_000_000;
  await app.processUploads(user, { deps: remote.deps, now: () => clock });
  [item] = await app.listAttachmentUploads(user);
  assert.equal(item.status, 'pending');
  assert.ok(item.nextAttemptAt > clock);
  const before = remote.calls.length;
  await app.processUploads(user, { deps: remote.deps, now: () => clock });
  assert.equal(remote.calls.length, before, 'waits for the backoff');
  remote.mode.api = null;
  clock = item.nextAttemptAt + 1;
  assert.equal((await app.processUploads(user, { deps: remote.deps, now: () => clock })).uploaded, 1);
});

test('signed download URLs are cached per user until shortly before expiry', async () => {
  app.clearAttachmentUrls();
  const remote = server();
  const first = await app.getAttachmentUrl('att', 'u1', remote.deps, 0);
  assert.equal(await app.getAttachmentUrl('att', 'u1', remote.deps, 200_000), first);
  assert.notEqual(await app.getAttachmentUrl('att', 'u1', remote.deps, 280_000), first);
  assert.notEqual(await app.getAttachmentUrl('att', 'u2', remote.deps, 0), first);
});
