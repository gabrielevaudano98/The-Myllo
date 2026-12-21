// #50 / #30 end to end: the real outbox (offline.ts) and the real Data API adapter (db.ts) against
// the in-memory fake, with and without migration 0003. Trash/restore/purge offline, cancellation
// of a pending delete, no orphans, and the read->write race closed by the revision filter.
// Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { createFakeDataApi } from './helpers/fakeDataApi.mjs';

const win = new EventTarget();
Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
const tails = new Map();
const nav = {
  onLine: true,
  locks: {
    request(name, options, callback) {
      const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
      tails.set(name, task.catch(() => {}));
      return task;
    },
  },
};
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });

const OWNER = 'synthetic-trash-owner';
let server;
globalThis.__trashDataApi = { from: (...a) => server.from(...a) };
globalThis.__trashAuth = {
  getSession: async () => ({ data: { user: { id: OWNER }, session: { userId: OWNER, expiresAt: '2099-01-01T00:00:00.000Z' } } }),
};
const output = await build({
  stdin: {
    contents: "export * from './src/services/offline.ts'; export * as db from './src/services/db.ts'; export { fetchCompleteArchive } from './src/services/archiveSnapshot.ts'; export { quoteRevision } from './src/domain/quoteRevision.ts';",
    resolveDir: process.cwd(), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-neon-client',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...a) => globalThis.__trashDataApi.from(...a) };\n' +
          'export const neonAuth = { getSession: (...a) => globalThis.__trashAuth.getSession(...a) };',
        loader: 'js',
      }));
    },
  }],
});
const app = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));

const doc = (id, extra = {}) => ({ id, date: '01/01/2026', createdAt: '2026-01-01T00:00:00.000Z', type: 'INTERNI', rooms: [], discount: 0, totalCost: 10, customModules: [], subject: 'Sintetico ' + id, ...extra });
const seed = () => ({
  clients: [{ id: 'c1', user_id: OWNER, name: 'Cliente sintetico', created_at: '2026-01-01T00:00:00.000Z' }],
  quotes: [
    { id: 'q1', client_id: 'c1', user_id: OWNER, quote_number: 1, quote_data: { ...doc('q1'), schemaVersion: 1 }, created_at: '2026-01-01T00:00:00.000Z' },
    { id: 'q2', client_id: 'c1', user_id: OWNER, quote_number: 2, quote_data: { ...doc('q2'), schemaVersion: 1 }, created_at: '2026-01-02T00:00:00.000Z' },
  ],
});
let scopeIndex = 0;
/** A fresh account scope (own IndexedDB) with the server archive loaded as the app does. */
async function open(migrated, options = {}) {
  server = createFakeDataApi(seed(), { migrated, ...options });
  app.db.resetServerFeatures();
  const scope = `${OWNER}-${++scopeIndex}`;
  globalThis.__trashAuth.getSession = async () => ({ data: { user: { id: scope }, session: { userId: scope, expiresAt: '2099-01-01T00:00:00.000Z' } } });
  for (const table of Object.values(server.tables)) for (const r of table) r.user_id = scope;
  await app.setUserScope(scope);
  const archive = await app.fetchCompleteArchive(scope);
  const token = await app.getSnapshotToken(scope);
  assert.equal(await app.replaceClientsAndQuotes(archive, scope, () => true, token), true);
  return scope;
}
const row = (table, id) => server.tables[table].find(r => r.id === id);
const queueTypes = async scope => (await app.peekQueue(scope, false)).map(e => e.value.type);
const local = async scope => (await app.getAllClientsWithQuotes(scope)).map(c => [c.info.id, c.quotes.map(q => q.id).sort()]);

test('migrated: delete -> trash on device and server; restore offline; purge; no orphans', async () => {
  const scope = await open(true);
  assert.equal(app.serverKeepsTrash(), true, 'learned from the archive read');

  await app.stageDeleteClient('c1', scope);
  assert.deepEqual(await local(scope), []);
  let trash = await app.getTrash(scope);
  assert.deepEqual(trash.clients.map(c => [c.info.id, c.quotes.map(q => q.id).sort()]), [['c1', ['q1', 'q2']]], 'the device trash works offline');
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.ok(row('clients', 'c1').deleted_at && row('quotes', 'q1').deleted_with_client, 'server trash, quotes cascaded');

  nav.onLine = false;
  await app.stageRestoreClient('c1', scope);
  assert.deepEqual(await local(scope), [['c1', ['q1', 'q2']]], 'back on the device at once');
  assert.deepEqual(await queueTypes(scope), ['restoreClient']);
  assert.deepEqual((await app.getTrash(scope)).clients, []);
  assert.equal(await app.processQueue(scope), 'offline');
  nav.onLine = true;
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.equal(row('clients', 'c1').deleted_at, null);
  assert.equal(row('quotes', 'q2').deleted_at, null, 'restored with its customer');

  await app.stageDeleteQuote('q2', scope);
  trash = await app.getTrash(scope);
  assert.deepEqual(trash.quotes.map(q => [q.quote.id, q.clientName]), [['q2', 'Cliente sintetico']]);
  await app.stageDeleteClient('c1', scope);
  assert.equal(await app.processQueue(scope), 'confirmed');
  // A quote cannot be restored while its customer is in the trash.
  await assert.rejects(app.stageRestoreQuote('q2', scope), error => error.name === 'ClientMissingError');

  assert.equal(await app.stagePurge({ clients: ['c1'], quotes: ['q2'] }, scope), 2);
  assert.deepEqual(await app.getTrash(scope), { clients: [], quotes: [] });
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.equal(row('clients', 'c1'), undefined);
  assert.deepEqual(server.tables.quotes, [], 'no orphan quote on the server');
  await app.setUserScope(undefined);
});

test('migrated: deleting then restoring before the replay cancels the delete; the restore is idempotent', async () => {
  const scope = await open(true);
  nav.onLine = false;
  await app.stageDeleteClient('c1', scope);
  await app.stageRestoreClient('c1', scope);
  assert.deepEqual(await queueTypes(scope), ['restoreClient'], 'the queued deletion was cancelled');
  nav.onLine = true;
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.equal(server.calls.filter(c => c.op === 'update' && c.payload?.deleted_at).length, 0, 'never trashed on the server');
  assert.equal(row('clients', 'c1').deleted_at, null);
  await app.setUserScope(undefined);
});

test('migrated: purge of an item restored on another device is a conflict with explicit choices', async () => {
  const scope = await open(true);
  await app.stageDeleteQuote('q1', scope);
  assert.equal(await app.processQueue(scope), 'confirmed');
  row('quotes', 'q1').deleted_at = null; // restored on another device
  await app.stagePurge({ quotes: ['q1'] }, scope);
  assert.equal(await app.processQueue(scope), 'error');
  assert.ok(row('quotes', 'q1'), 'never purged silently');
  const status = await app.queueStatus(scope);
  assert.equal(status.blockedOperations[0].type, 'purgeQuote');
  assert.equal(status.blockedOperations[0].revisionConflict, true);
  const [entry] = await app.peekQueue(scope, false);
  assert.equal(await app.retryQueueEntry(entry.key, scope), true, 'explicit "delete anyway"');
  assert.equal(await app.processQueue(scope, { manual: true }), 'confirmed');
  assert.equal(row('quotes', 'q1'), undefined);
  await app.setUserScope(undefined);
});

test('baseline (0003 not applied): deletion stays a hard delete, nothing in the device trash', async () => {
  const scope = await open(false);
  assert.equal(app.serverKeepsTrash(), false);
  await app.stageDeleteClient('c1', scope);
  assert.deepEqual(await app.getTrash(scope), { clients: [], quotes: [] });
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.equal(row('clients', 'c1'), undefined);
  assert.deepEqual(server.tables.quotes, [], 'quotes deleted first, no orphan');
  await app.setUserScope(undefined);
});

test('#30 migrated: a write landing between the revision check and the update is a conflict, not a lost update', async () => {
  let raced = false;
  const scope = await open(true, {
    beforeRun(call, tables) {
      // Another device saves q1 right after this device's revision check.
      if (!raced && call.table === 'quotes' && call.op === 'update' && call.filters.some(([k]) => k === 'revision')) {
        raced = true;
        const q = tables.quotes.find(r => r.id === 'q1');
        Object.assign(q, { quote_data: { ...q.quote_data, subject: 'Salvato dall’altro dispositivo' }, revision: q.revision + 1 });
      }
    },
  });
  await app.stageQuote('c1', doc('q1', { subject: 'Questo dispositivo' }), scope);
  assert.equal(await app.processQueue(scope), 'error');
  assert.equal(raced, true);
  assert.equal(row('quotes', 'q1').quote_data.subject, 'Salvato dall’altro dispositivo', 'nothing overwritten');
  const status = await app.queueStatus(scope);
  assert.equal(status.blockedOperations[0].revisionConflict, true);
  // Explicit "use my version": unconditioned overwrite of the live row.
  const [entry] = await app.peekQueue(scope, false);
  await app.retryQueueEntry(entry.key, scope);
  assert.equal(await app.processQueue(scope, { manual: true }), 'confirmed');
  assert.equal(row('quotes', 'q1').quote_data.subject, 'Questo dispositivo');
  await app.setUserScope(undefined);
});

test('#30 baseline: same race, only the client-side check is available (documented limit), writes stay unconditioned', async () => {
  let raced = false;
  const scope = await open(false, {
    beforeRun(call, tables) {
      if (!raced && call.table === 'quotes' && call.op === 'update') {
        raced = true;
        const q = tables.quotes.find(r => r.id === 'q1');
        q.quote_data = { ...q.quote_data, subject: 'Salvato dall’altro dispositivo' };
      }
    },
  });
  await app.stageQuote('c1', doc('q1', { subject: 'Questo dispositivo' }), scope);
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.ok(!server.calls.some(c => c.filters.some(([k]) => k === 'revision')), 'no revision column used');
  assert.equal(row('quotes', 'q1').quote_data.subject, 'Questo dispositivo', 'the window the migration closes');
  await app.setUserScope(undefined);
});
