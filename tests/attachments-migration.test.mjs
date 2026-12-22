// Migration of local photos to private attachments (#61): fake-indexeddb, a
// synthetic storage API, two "devices" as two module instances with their own
// IndexedDB factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

globalThis.IDBKeyRange = IDBKeyRange;
globalThis.indexedDB = new IDBFactory();
Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const output = await build({
  stdin: {
    contents: ['offline', 'attachments/migrator', 'attachments/queue', 'attachments/urls'].map(m => `export * from '../src/services/${m}.ts';`).join('\n')
      + ['pdfImages', 'photoCommands', 'quoteRevision'].map(m => `\nexport * from '../src/domain/${m}.ts';`).join('')
      + "\nexport { requiredQuoteSchemaVersion } from '../src/services/contracts/records.ts';",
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
let instances = 0;
/** A separate app instance with its own IndexedDB: use `await device.on()` before touching it. */
async function makeDevice(user = 'owner') {
  const factory = new IDBFactory();
  const app = await import(`data:text/javascript;base64,${Buffer.from(`${output.outputFiles[0].text}\n//${++instances}`).toString('base64')}`);
  const on = () => { globalThis.indexedDB = factory; return app; };
  await on().setUserScope(user);
  return { app, on, user };
}

const jpeg = tag => `data:image/jpeg;base64,${Buffer.from(`synthetic-${tag}`).toString('base64')}`;
const quote = () => ({
  id: 'q1', type: 'INTERNI', date: '01/12/2026', discount: 0, totalCost: 0,
  rooms: [{ id: 'r1', name: 'Sala', referencePhotos: [{ id: 'p1', name: 'muffa.jpg', dataUrl: jpeg('muffa') }] }],
  renderingPhotos: [{ id: 'g1', description: 'Proposta', dataUrl: jpeg('render') }],
});

/** Storage API double shared by the devices: rows, objects and switches. */
function server(mode = {}) {
  const rows = new Map();
  const objects = new Map();
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const deps = {
    getToken: async () => 'synthetic-token',
    fetch: async (url, init) => {
      if (mode.offline) throw new TypeError('offline');
      if (url === '/api/attachments') {
        const body = JSON.parse(init.body);
        calls.push(body.op);
        if (mode.unconfigured) return json({ code: 'NOT_CONFIGURED', error: 'x' }, 503);
        const row = rows.get(body.id);
        if (body.op === 'url') return row?.ready ? json({ url: `https://store.example.invalid/${body.id}`, expiresIn: 300 }) : json({ code: 'NOT_FOUND' }, 404);
        if (body.op === 'upload') {
          if (!row) rows.set(body.id, { ...body, ready: false });
          else if (row.sha256 !== body.sha256) return json({ code: 'ID_CONFLICT' }, 409);
          return rows.get(body.id).ready ? json({ status: 'ready' }) : json({ status: 'pending', upload: { url: `https://store.example.invalid/${body.id}`, method: 'PUT', headers: {} } });
        }
        if (!objects.has(body.id)) return json({ code: 'OBJECT_MISSING' }, 409);
        if (mode.failComplete) return json({ code: 'STORAGE_FAILED' }, 502);
        row.ready = true;
        return json({ status: 'ready' });
      }
      const id = String(url).split('/').pop();
      if (init?.method === 'PUT') {
        calls.push('PUT');
        objects.set(id, Buffer.from(await init.body.arrayBuffer()));
        return new Response(null, { status: 200 });
      }
      return new Response(objects.get(id), { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    },
  };
  return { deps, rows, objects, calls, mode };
}

const raw = async (device, store) => device.on().withOfflineTransaction(device.user, [store], 'readonly', tx => {
  const out = { rows: [] };
  const read = tx.objectStore(store).getAll();
  read.onsuccess = () => { out.rows = read.result; };
  return out;
}).then(out => out.rows);
const storedQuote = async device => (await raw(device, 'quotes'))[0].quote_data;
const options = (remote, extra = {}) => ({ deps: remote.deps, onChanged: () => {}, ...extra });
async function seeded() {
  const device = await makeDevice();
  await device.on().saveQuote('c1', quote(), device.user);
  return device;
}

test('an unconfigured server leaves quotes, blobs and queues untouched', async () => {
  const device = await seeded();
  const before = [await raw(device, 'quotes'), await raw(device, 'blobs'), await raw(device, 'queue')];
  const remote = server({ unconfigured: true });
  assert.deepEqual(await device.on().syncPhotos(device.user, options(remote)), { state: 'unconfigured', linked: 0, remaining: 0 });
  assert.deepEqual([await raw(device, 'quotes'), await raw(device, 'blobs'), await raw(device, 'queue')], before);
  assert.deepEqual(await raw(device, 'uploads'), []);
  assert.deepEqual(remote.calls, ['url']);
});

test('the blob stays until the server confirms, then the document gets the reference; repeating changes nothing', async () => {
  const device = await seeded();
  const remote = server({ failComplete: true });
  assert.equal((await device.on().syncPhotos(device.user, options(remote))).linked, 0);
  assert.equal((await raw(device, 'uploads')).length, 2);
  assert.equal((await raw(device, 'blobs')).length, 2);
  assert.ok(!JSON.stringify(await storedQuote(device)).includes('attachmentId'), 'no reference before the ack');
  assert.equal((await raw(device, 'queue')).length, 0);

  remote.mode.failComplete = false;
  // Reopened later: the backoff is over.
  const later = () => Date.now() + 3_600_000;
  assert.deepEqual(await device.on().syncPhotos(device.user, options(remote, { now: later })), { state: 'synced', linked: 2, remaining: 0 });
  const linked = await storedQuote(device);
  assert.equal(linked.schemaVersion, 2);
  assert.ok(linked.rooms[0].referencePhotos[0].attachmentId);
  assert.ok(linked.renderingPhotos[0].attachmentId);
  assert.equal((await raw(device, 'blobs')).length, 2, 'local bytes are never removed');
  assert.ok(linked.renderingPhotos[0].blobRef);
  const [entry] = await device.on().peekQueue(device.user);
  assert.equal(entry.value.type, 'updateQuote');
  // Existing bytes are sent as they are.
  assert.deepEqual([...remote.objects.values()].map(String).sort(), ['synthetic-muffa', 'synthetic-render']);
  // Server copy: the rendering leaves quote_data only now that it is confirmed.
  const server2 = device.on().withoutUploadedBytes(entry.value.payload.quote.renderingPhotos[0]);
  assert.deepEqual([server2.dataUrl, server2.blobRef, server2.attachmentId], ['', undefined, linked.renderingPhotos[0].attachmentId]);

  const puts = remote.calls.filter(c => c === 'PUT').length;
  assert.deepEqual(await device.on().syncPhotos(device.user, options(remote)), { state: 'synced', linked: 0, remaining: 0 });
  assert.equal(remote.calls.filter(c => c === 'PUT').length, puts);
});

test('a quote open in the editor is not written under it; the link is handed over and written later', async () => {
  const device = await seeded();
  const remote = server();
  const links = [];
  await device.on().syncPhotos(device.user, options(remote, { isBusy: () => true, onBusyLink: link => links.push(link) }));
  assert.equal(links.length, 2);
  assert.ok(!JSON.stringify(await storedQuote(device)).includes('attachmentId'));
  assert.equal(links.reduce((q, link) => device.app.applyPhotoLink(q, link), quote()).schemaVersion, 2);
  const uploads = remote.calls.filter(c => c === 'upload').length;
  assert.equal((await device.on().syncPhotos(device.user, options(remote))).linked, 2);
  assert.equal(remote.calls.filter(c => c === 'upload').length, uploads, 'no second upload');
});

test('a second device sees the same photos; the first keeps its bytes after an archive refresh', async () => {
  const first = await seeded();
  const second = await makeDevice();
  const remote = server();
  await first.on().syncPhotos(first.user, options(remote));
  const sent = (await first.on().peekQueue(first.user))[0].value.payload.quote;
  // What db.ts writes: no bytes for reference photos, none for confirmed renderings.
  const serverQuote = () => structuredClone({
    ...sent, schemaVersion: 2,
    rooms: sent.rooms.map(room => ({ ...room, referencePhotos: room.referencePhotos.map(({ dataUrl, blobRef, ...rest }) => rest) })),
    renderingPhotos: sent.renderingPhotos.map(photo => first.app.withoutUploadedBytes(photo)),
  });
  assert.ok(!JSON.stringify(serverQuote()).includes('base64'));
  const archive = () => ({
    complete: true, counts: { clients: 1, quotes: 1 },
    clients: [{ info: { id: 'c1', name: 'Cliente di prova' }, quotes: [serverQuote()] }],
  });
  const refresh = async device => {
    const app = device.on();
    for (const { key } of await app.peekQueue(device.user, false)) await app.withOfflineTransaction(device.user, ['queue'], 'readwrite', tx => tx.objectStore('queue').delete(key));
    assert.equal(await app.replaceClientsAndQuotes(archive(), device.user, () => true, await app.getSnapshotToken(device.user)), true);
  };

  await refresh(first);
  assert.equal((await raw(first, 'blobs')).length, 2);
  assert.ok((await storedQuote(first)).renderingPhotos[0].blobRef);

  await refresh(second);
  const there = await storedQuote(second);
  assert.equal((await raw(second, 'blobs')).length, 0);
  const app = second.on();
  const resolved = await app.resolvePdfImages(there, app.pdfImageSources(second.user, remote.deps));
  assert.equal(resolved.unresolved, 0);
  assert.deepEqual(app.buildPdfImageItems(resolved.quote).map(i => i.dataUrl), [jpeg('muffa'), jpeg('render')]);
  assert.equal(there.renderingPhotos[0].dataUrl, '', 'the input is not modified');
  // Nothing to migrate on the second device.
  assert.deepEqual(await app.syncPhotos(second.user, options(remote)), { state: 'synced', linked: 0, remaining: 0 });
});

test('a photo removed before it was sent is not uploaded', async () => {
  const device = await seeded();
  const remote = server({ failComplete: true });
  await device.on().syncPhotos(device.user, options(remote));
  await device.on().saveQuote('c1', { ...quote(), renderingPhotos: [] }, device.user);
  remote.mode.failComplete = false;
  assert.equal((await device.on().syncPhotos(device.user, options(remote, { now: () => Date.now() + 3_600_000 }))).remaining, 0);
  assert.equal([...remote.rows.values()].filter(row => row.ready).length, 1);
  assert.equal((await raw(device, 'blobs')).length, 1);
});

test('PDF: only client photos, remote ones with timeout and fallback', async () => {
  const { app } = await makeDevice();
  const q = {
    type: 'INTERNI',
    rooms: [{ id: 'r', name: 'Sala', referencePhotos: [
      { id: 'a', name: 'a', dataUrl: '', attachmentId: 'slow' },
      { id: 'b', name: 'b', dataUrl: jpeg('secret'), visibility: 'internal' },
    ] }],
    renderingPhotos: [{ id: 'c', dataUrl: '', attachmentId: 'gone' }, { id: 'd', dataUrl: '', attachmentId: 'ok' }],
  };
  const asked = [];
  const { quote: out, unresolved } = await app.resolvePdfImages(q, {
    timeoutMs: 30,
    getUrl: async id => { asked.push(id); if (id === 'slow') await new Promise(r => setTimeout(r, 200)); return id; },
    fetch: async url => url === 'gone' ? new Response(null, { status: 404 }) : new Response('x', { headers: { 'Content-Type': 'image/png' } }),
  });
  assert.equal(unresolved, 2);
  assert.deepEqual(app.buildPdfImageItems(out).map(i => [i.key, i.available]), [['room:r:a', false], ['render:c', false], ['render:d', true]]);
  assert.ok(!asked.includes('b'));
});

test('schema version and revision: 0.0.3 documents are unchanged, sync fields raise the version', async () => {
  const { app } = await makeDevice();
  assert.equal(app.requiredQuoteSchemaVersion(quote()), 1);
  const marked = quote();
  marked.rooms[0].referencePhotos[0].visibility = 'internal';
  assert.equal(app.requiredQuoteSchemaVersion(marked), 2);
  assert.notEqual(app.quoteRevision(marked), app.quoteRevision(quote()));
  const stripped = quote();
  delete stripped.rooms[0].referencePhotos[0].dataUrl;
  assert.equal(app.quoteRevision(stripped), app.quoteRevision(quote()));
});

test('20 new photos are prepared one at a time, yielding to the app between them', async () => {
  const { app } = await makeDevice();
  const files = Array.from({ length: 20 }, (_, i) => ({ name: `f${i}.jpg`, type: 'image/jpeg', size: 4 * 1024 * 1024 }));
  files.push({ name: 'doc.pdf', type: 'application/pdf', size: 10 });
  let active = 0, most = 0, ticks = 0;
  const timer = setInterval(() => ticks++, 0);
  const ready = [];
  const outcomes = await app.preparePhotos(files, photo => ready.push(photo), async () => {
    most = Math.max(most, ++active);
    await new Promise(r => setTimeout(r, 2));
    active--;
    return jpeg('x');
  });
  clearInterval(timer);
  assert.equal(most, 1);
  assert.equal(ready.length, 20);
  assert.equal(outcomes.at(-1).result, 'not-image');
  assert.ok(ticks >= 20);
});
