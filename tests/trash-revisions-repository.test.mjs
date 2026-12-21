// #50 / #30: repository (db.ts, archiveSnapshot.ts) against the fake Data API in both modes:
// the current production schema (baseline, migration 0003 not applied) and the migrated one.
// No backend, synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createFakeDataApi } from './helpers/fakeDataApi.mjs';

// One bundle for both modules, so they share db.ts (and its schema cache).
const compiled = await build({
  stdin: { contents: "export * from './src/services/archiveSnapshot.ts'; export * as db from './src/services/db.ts';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...a) => globalThis.__fake.from(...a) }; export const neonAuth = {};',
        loader: 'js',
      }));
    },
  }],
});
const archive = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const db = archive.db;

const U = 'synthetic-owner';
const doc = (id, extra = {}) => ({ id, date: '01/01/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost: 10, customModules: [], schemaVersion: 1, ...extra });
const seed = () => ({
  clients: [
    { id: 'c1', user_id: U, name: 'Cliente Uno', created_at: '2026-01-02T00:00:00.000Z' },
    { id: 'c2', user_id: U, name: 'Cliente Due', created_at: '2026-01-01T00:00:00.000Z' },
    { id: 'cx', user_id: 'other-owner', name: 'Altro account', created_at: '2026-01-01T00:00:00.000Z' },
  ],
  quotes: [
    { id: 'q1', client_id: 'c1', user_id: U, quote_number: 1, quote_data: doc('q1'), created_at: '2026-01-03T00:00:00.000Z' },
    { id: 'q2', client_id: 'c1', user_id: U, quote_number: 2, quote_data: doc('q2'), created_at: '2026-01-04T00:00:00.000Z' },
    { id: 'q3', client_id: 'c2', user_id: U, quote_number: 3, quote_data: doc('q3'), created_at: '2026-01-05T00:00:00.000Z' },
  ],
  company_settings: [{ user_id: U, settings: { name: 'Ditta sintetica' } }],
});
function use(migrated, options = {}) {
  const fake = createFakeDataApi(seed(), { migrated, ...options });
  globalThis.__fake = fake;
  db.resetServerFeatures();
  return fake;
}
const row = (fake, table, id) => fake.tables[table].find(r => r.id === id);

test('baseline schema (0003 not applied): detected, deletions stay hard deletes, no trash', async () => {
  const fake = use(false);
  assert.deepEqual(await db.getServerFeatures(U), { trash: false, revision: false });
  assert.deepEqual(db.knownServerFeatures(), { trash: false, revision: false });
  await db.deleteClient('c1', U, { expectedRevision: 4 });
  assert.equal(row(fake, 'clients', 'c1'), undefined, 'hard delete as today');
  assert.deepEqual(fake.tables.quotes.map(q => q.id), ['q3'], 'its quotes too (no orphan)');
  assert.ok(!fake.calls.some(c => c.op !== 'select' && c.filters.some(([k]) => k === 'revision' || k === 'deleted_at')), 'never sends the new columns');
  assert.equal(await archive.fetchServerTrash(U), null, 'no server trash on the baseline schema');
  const meta = {};
  const copy = await db.getQuoteForRevisionCheck('q3', U, meta);
  assert.equal(copy.id, 'q3');
  assert.equal(meta.revision, undefined, 'no server revision: the client-side check alone applies');
  await db.updateQuote(doc('q3', { totalCost: 99 }), U, { expectedRevision: meta.revision });
  assert.equal(row(fake, 'quotes', 'q3').quote_data.totalCost, 99);
  await assert.rejects(db.restoreClient('c1', U), error => error.code === 'PGRST116', 'a hard-deleted customer cannot be restored');
  await db.restoreQuote('q3', U); // still there: a deletion that never reached the server, nothing to do
});

test('a transient failure of the schema probe is thrown, never guessed as a destructive fallback', async () => {
  const fake = use(false);
  fake.failures.set('clients.select', { error: { message: 'upstream down' }, status: 503 });
  await assert.rejects(db.deleteClient('c1', U), error => error.status === 503);
  assert.ok(row(fake, 'clients', 'c1'), 'nothing deleted');
  assert.equal(db.knownServerFeatures(), null, 'not cached');
});

test('migrated schema: deleting a customer moves it and its quotes to the trash in one write', async () => {
  const fake = use(true);
  assert.deepEqual(await db.getServerFeatures(U), { trash: true, revision: true });
  await db.deleteQuote('q2', U);
  assert.ok(row(fake, 'quotes', 'q2').deleted_at, 'quote deleted on its own');
  assert.equal(row(fake, 'quotes', 'q2').deleted_with_client, false);
  await db.deleteClient('c1', U);
  assert.ok(row(fake, 'clients', 'c1').deleted_at);
  assert.equal(row(fake, 'quotes', 'q1').deleted_with_client, true, 'cascade by the database');
  assert.equal(fake.calls.filter(c => c.op === 'update' && c.table === 'quotes').length, 1, 'only the single-quote delete touched quotes from the client');
  assert.equal(fake.calls.filter(c => c.op === 'delete').length, 0, 'nothing hard deleted');

  const live = await archive.fetchCompleteArchive(U);
  assert.deepEqual(live.clients.map(c => c.info.id), ['c2'], 'the archive lists live rows only');
  assert.deepEqual(live.counts, { clients: 1, quotes: 1 });

  const trash = await archive.fetchServerTrash(U);
  assert.deepEqual(trash.clients.map(c => [c.info.id, c.quotes.map(q => q.id)]), [['c1', ['q1']]]);
  assert.deepEqual(trash.quotes.map(q => [q.clientId, q.quote.id]), [['c1', 'q2']], 'deleted before, on its own');

  // A quote cannot come back under a customer still in the trash.
  await assert.rejects(db.restoreQuote('q2', U), error => error.code === '23503');
  await db.restoreClient('c1', U);
  assert.equal(row(fake, 'clients', 'c1').deleted_at, null);
  assert.equal(row(fake, 'quotes', 'q1').deleted_at, null, 'restored with its customer');
  assert.ok(row(fake, 'quotes', 'q2').deleted_at, 'the quote deleted on its own stays in the trash');
  await db.restoreQuote('q2', U);
  assert.equal(row(fake, 'quotes', 'q2').deleted_at, null);
  await db.restoreQuote('q2', U); // idempotent: already live
  await assert.rejects(db.restoreQuote('nope', U), error => error.code === 'PGRST116');
});

test('migrated schema: permanent deletion only from the trash; restored elsewhere is a conflict', async () => {
  const fake = use(true);
  await db.deleteClient('c1', U);
  await db.purgeClient('c1', U);
  assert.equal(row(fake, 'clients', 'c1'), undefined);
  assert.deepEqual(fake.tables.quotes.map(q => q.id), ['q3'], 'its quotes go with it (FK cascade)');
  assert.equal(await db.purgeClient('c1', U), null, 'already gone: confirmed');

  await assert.rejects(db.purgeQuote('q3', U), error => error.code === 'MYLLO_REVISION_CONFLICT', 'a live quote is never purged silently');
  assert.ok(row(fake, 'quotes', 'q3'));
  await db.purgeQuote('q3', U, { force: true });
  assert.equal(row(fake, 'quotes', 'q3'), undefined, 'explicit choice after the conflict');
});

test('migrated schema: a stale write affects 0 rows and becomes an explicit conflict (#30)', async () => {
  const fake = use(true);
  const meta = {};
  await db.getQuoteForRevisionCheck('q1', U, meta);
  assert.equal(meta.revision, 1);
  // Another device writes between the read and the write.
  row(fake, 'quotes', 'q1').revision = 2;
  await assert.rejects(db.updateQuote(doc('q1', { totalCost: 1 }), U, { expectedRevision: meta.revision }), error => error.code === 'MYLLO_REVISION_CONFLICT' && error.status === 409);
  assert.equal(row(fake, 'quotes', 'q1').quote_data.totalCost, 10, 'nothing overwritten');
  const update = fake.calls.filter(c => c.op === 'update' && c.table === 'quotes').at(-1);
  assert.deepEqual(update.filters.find(([k]) => k === 'revision'), ['revision', 1], 'PostgREST filter revision=eq.1');
  await db.updateQuote(doc('q1', { totalCost: 2 }), U, { expectedRevision: 2 });
  assert.equal(row(fake, 'quotes', 'q1').revision, 3, 'bumped by the database');

  const clientMeta = {};
  await db.getClientForRevisionCheck('c2', U, clientMeta);
  await db.updateClient({ id: 'c2', name: 'Nuovo nome' }, U, { expectedRevision: clientMeta.revision });
  await assert.rejects(db.updateClient({ id: 'c2', name: 'Vecchio' }, U, { expectedRevision: clientMeta.revision }), error => error.code === 'MYLLO_REVISION_CONFLICT');
  await assert.rejects(db.deleteClient('c2', U, { expectedRevision: clientMeta.revision }), error => error.code === 'MYLLO_REVISION_CONFLICT');
  assert.equal(row(fake, 'clients', 'c2').deleted_at, null);

  const settingsMeta = {};
  assert.deepEqual(await db.getCompanySettings(U, settingsMeta), { name: 'Ditta sintetica' });
  await db.upsertCompanySettings(U, { name: 'A' }, { expectedRevision: settingsMeta.revision });
  await assert.rejects(db.upsertCompanySettings(U, { name: 'B' }, { expectedRevision: settingsMeta.revision }), error => error.code === 'MYLLO_REVISION_CONFLICT');
  assert.deepEqual(fake.tables.company_settings[0].settings, { name: 'A' });
});

test('migrated schema: a quote in the trash reads as gone and is never edited', async () => {
  const fake = use(true);
  await db.deleteQuote('q1', U);
  assert.equal(await db.getQuoteForRevisionCheck('q1', U, {}), null);
  await assert.rejects(db.updateQuote(doc('q1', { totalCost: 5 }), U), error => error.code === 'PGRST116');
  assert.equal(row(fake, 'quotes', 'q1').quote_data.totalCost, 10);
  // Deleting again (another device already did) is confirmed, even with a revision.
  assert.equal(await db.deleteQuote('q1', U, { expectedRevision: 1 }), null);
});

test('retention: items older than 30 days are purged when the trash is read', async () => {
  const fake = use(true);
  await db.deleteClient('c2', U);
  row(fake, 'clients', 'c2').deleted_at = '2026-01-01T00:00:00.000Z';
  row(fake, 'quotes', 'q3').deleted_at = '2026-01-01T00:00:00.000Z';
  await db.deleteQuote('q1', U); // recent
  const trash = await archive.fetchServerTrash(U);
  assert.equal(row(fake, 'clients', 'c2'), undefined, 'expired customer purged');
  assert.deepEqual(trash.clients, []);
  assert.deepEqual(trash.quotes.map(q => q.quote.id), ['q1']);
  assert.ok(row(fake, 'clients', 'cx'), 'another account is never touched');
});

test('rollback detection: a 42703 after the migration was assumed switches to the baseline path', async () => {
  let fake = use(true);
  await db.getServerFeatures(U);
  // The owner ran the down migration: same session, columns gone.
  fake = createFakeDataApi(seed(), { migrated: false });
  globalThis.__fake = fake;
  await db.deleteQuote('q1', U);
  assert.equal(row(fake, 'quotes', 'q1'), undefined, 'fell back to the hard delete');
  assert.deepEqual(db.knownServerFeatures(), { trash: false, revision: false });
});
