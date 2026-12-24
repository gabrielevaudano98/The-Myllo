// #56: the PDF actually sent is queued as `revision_pdf` (id = revision id), linked to the revision
// once uploaded, and opened back from storage, from the device, or rebuilt and labelled.
// fake-indexeddb, synthetic bytes, mocked Data API and storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.__rpc = async () => ({ data: {}, error: null });

const output = await build({
  stdin: {
    contents: "export * from '../src/services/offline.ts';\nexport * from '../src/services/attachments/queue.ts';\nexport * from '../src/services/revisionPdf.ts';\nexport { AttachmentError } from '../src/services/attachments/upload.ts';\n",
    resolveDir: dirname(fileURLToPath(import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^(\.\/db|\.\.\/auth|\.\.\/\.\.\/integrations\/neon\/client|\.\/pdfService)$/ }, args => ({ path: args.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({
        contents: args.path === '../auth' ? 'export const getAccessToken = async () => "synthetic-token";'
          : args.path.endsWith('neon/client') ? 'export const dataApi = { rpc: (...a) => globalThis.__rpc(...a), from() { throw new Error("no table reads here"); } };'
          : 'export {};',
        loader: 'js',
      }));
    },
  }],
});
const app = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));

const bytes = Buffer.from('%PDF-1.4 synthetic sent pdf');
const preparedPdf = { dataUrl: `data:application/pdf;base64,${bytes.toString('base64')}`, mime: 'application/pdf', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
const enqueue = (request, file, userId) => app.enqueueAttachment(request, file, userId, async (blob, kind) => {
  assert.equal(kind, 'revision_pdf');
  assert.equal(blob.type, 'application/pdf');
  return preparedPdf;
});
const REV = '00000000-0000-4000-8000-000000056001';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const storage = () => ({
  getToken: async () => 'synthetic-token',
  fetch: async (url, init) => {
    if (url === '/api/attachments') {
      const body = JSON.parse(init.body);
      if (body.op === 'upload') return json({ status: 'pending', upload: { url: 'https://store.example.invalid/put', method: 'PUT', headers: {} } });
      return json({ status: 'ready' });
    }
    return new Response(null, { status: 200 });
  },
});

test('the sent PDF is queued offline as revision_pdf with the revision id, and announced', async () => {
  const user = 'u-keep';
  await app.setUserScope(user);
  let announced = 0;
  window.addEventListener('myllo:queue', () => announced++, { once: true });
  assert.equal(await app.keepRevisionPdf({ revisionId: REV, quoteId: 'q1', pdf: new Blob([bytes], { type: 'application/pdf' }), userId: user }, enqueue), true);
  const [record] = await app.listAttachmentUploads(user);
  assert.equal(record.id, REV);
  assert.equal(record.kind, 'revision_pdf');
  assert.equal(record.quoteId, 'q1');
  assert.equal(record.visibility, 'internal');
  assert.deepEqual(record.revisionPdf, { revisionId: REV });
  assert.equal(announced, 1);
  // A file the queue refuses (e.g. too large) never breaks the send.
  assert.equal(await app.keepRevisionPdf({ revisionId: REV, quoteId: 'q1', pdf: new Blob(['x']), userId: user }, async () => { throw new Error('TOO_LARGE'); }), false);
});

test('once uploaded the PDF is linked to its revision; a missing revision keeps it queued; no 0015 is fine', async () => {
  const user = 'u-link';
  await app.setUserScope(user);
  await app.keepRevisionPdf({ revisionId: REV, quoteId: 'q1', pdf: new Blob([bytes], { type: 'application/pdf' }), userId: user }, enqueue);
  const calls = [];
  const onUploaded = record => app.isRevisionPdfUpload(record) ? app.linkRevisionPdf(record) : undefined;

  globalThis.__rpc = async (fn, args) => { calls.push([fn, args]); return { data: null, error: { code: 'P0002', message: 'MYLLO_REVISION_NOT_FOUND' }, status: 404 }; };
  let result = await app.processUploads(user, { deps: storage(), onUploaded });
  assert.equal(result.remaining, 1, 'kept until the revision reaches the server');
  assert.deepEqual(calls, [['myllo_attach_revision_pdf', { p_revision_id: REV }]]);

  globalThis.__rpc = async (fn, args) => { calls.push([fn, args]); return { data: { pdf_object_key: 'o/x', replayed: false }, error: null }; };
  result = await app.processUploads(user, { deps: storage(), onUploaded, now: () => Date.now() + 3_600_000 });
  assert.equal(result.uploaded, 1);
  assert.equal(result.remaining, 0);

  await app.keepRevisionPdf({ revisionId: REV, quoteId: 'q1', pdf: new Blob([bytes], { type: 'application/pdf' }), userId: user }, enqueue);
  globalThis.__rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'function not found' }, status: 404 });
  result = await app.processUploads(user, { deps: storage(), onUploaded });
  assert.equal(result.remaining, 0, 'without 0015 the file is still found by the revision id');
});

const openDeps = (overrides = {}) => ({
  online: () => true,
  getUrl: async () => 'https://store.example.invalid/get/1',
  fetch: async () => new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
  listUploads: async () => [],
  readUpload: async () => null,
  getRevision: async () => { throw new Error('not expected'); },
  rebuild: async () => { throw new Error('not expected'); },
  ...overrides,
});
const notFound = async () => { throw new app.AttachmentError('NOT_FOUND', 404, 'Allegato non trovato.'); };

test('openRevisionPdf: stored file first, labelled with the revision', async () => {
  const opened = await app.openRevisionPdf(REV, { userId: 'u', printedRef: '42', revisionNo: 2 }, openDeps());
  assert.equal(opened.source, 'stored');
  assert.equal(opened.name, 'Preventivo_42_rev2.pdf');
  assert.equal(opened.notice, undefined);
  const blob = opened.doc.output('blob');
  assert.equal(blob.type, 'application/pdf');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes);
});

test('openRevisionPdf: the copy still on the device, also offline', async () => {
  const deps = openDeps({
    online: () => false,
    listUploads: async () => [{ id: REV, kind: 'revision_pdf', blobRef: 'h' }],
    readUpload: async () => preparedPdf.dataUrl,
  });
  const opened = await app.openRevisionPdf(REV, { userId: 'u' }, deps);
  assert.equal(opened.source, 'device');
  assert.deepEqual(Buffer.from(await opened.doc.output('blob').arrayBuffer()), bytes);
});

test('openRevisionPdf: no stored file → rebuilt from the snapshot and said so; offline → Italian error', async () => {
  const rebuilt = { kind: 'jspdf' };
  const deps = openDeps({
    getUrl: notFound,
    getRevision: async () => ({ printedRef: '7', revisionNo: 1, quoteSnapshot: { id: 'q' }, clientSnapshot: {}, companySnapshot: {} }),
    rebuild: async quote => { assert.equal(quote.id, 'q'); return rebuilt; },
  });
  const opened = await app.openRevisionPdf(REV, { userId: 'u' }, deps);
  assert.equal(opened.source, 'reconstruction');
  assert.equal(opened.doc, rebuilt);
  assert.equal(opened.name, 'Preventivo_7_rev1_ricostruito.pdf');
  assert.equal(opened.notice, app.RECONSTRUCTION_NOTICE);
  assert.match(opened.notice, /ricostruito/);

  await assert.rejects(app.openRevisionPdf(REV, { userId: 'u' }, openDeps({ online: () => false })), error => error.code === 'OFFLINE' && error.message === app.OFFLINE_NOTICE);
  await assert.rejects(app.openRevisionPdf(REV, { userId: 'u' }, openDeps({ getUrl: notFound, getRevision: async () => null })), /Revisione non trovata/);
});
