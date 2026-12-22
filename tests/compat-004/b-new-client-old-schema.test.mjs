// #68 (b): the current build against a database without 0004..latest (web released before the
// migrations, or migrations reverted): core flows work, new features report "not available" and
// what they queued stays on the device.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { clusterSkip, startCluster, upTo, versions } from './helpers/cluster.mjs';
import { makeDataApi } from './helpers/dataApi.mjs';
import { browser, loadBuild } from './helpers/builds.mjs';
import { client, EXTENSIONS, quote, uuid } from './helpers/data.mjs';

const skip = clusterSkip;
const A = 'compat-b';
let cluster, me, app;
const rows = sql => cluster.json(sql);
const row = id => rows(`SELECT * FROM public.quotes WHERE id = '${id}'`)[0];

before(async () => {
  if (skip) return;
  cluster = startCluster();
  cluster.migrate(...upTo('0003'));
  me = browser(A);
  me.api = makeDataApi(cluster, () => me.userId);
  app = await loadBuild('current');
  await app.offline.setUserScope(A);
  await app.offline.initDB(A);
});
after(() => cluster?.stop());

test('workspaces are reported unavailable and rows are filtered by account', { skip }, async () => {
  assert.deepEqual(await app.workspace.refreshWorkspaces(A), { available: false, memberships: [] });
  assert.deepEqual(await app.workspace.rowScope(A), ['user_id', A]);
});

test('create, edit, offline replay, trash, restore, settings, archive', { skip }, async () => {
  navigator.onLine = false;
  await app.offline.stageClient(client('c1'), 'createClient', A);
  const draft = quote('q1', { ...EXTENSIONS, pricing: { vat: { mode: 'rate', ratePct: 22 } } });
  await app.offline.stageNewQuote('c1', draft, A);
  await app.offline.stageQuote('c1', { ...draft, subject: 'Modificato offline' }, A);
  await app.offline.stageSettings({ name: 'Impresa sintetica' }, A);
  navigator.onLine = true;
  assert.equal(await app.offline.processQueue(A, { manual: true }), 'confirmed');
  assert.equal(await app.offline.pendingCount(A), 0);
  assert.equal(row('q1').quote_data.subject, 'Modificato offline');
  assert.equal(row('q1').quote_data.schemaVersion, 2);
  assert.deepEqual(row('q1').quote_data.workSite, EXTENSIONS.workSite);
  assert.equal((await app.db.getCompanySettings(A)).name, 'Impresa sintetica');

  const archive = await app.archive.fetchCompleteArchive(A);
  assert.deepEqual(archive.clients.flatMap(c => c.quotes.map(q => q.id)), ['q1']);
  assert.equal(await app.archive.quoteIndexAvailable(A), false);

  await app.offline.stageDeleteClient('c1', A);
  await app.offline.processQueue(A, { manual: true });
  assert.ok(row('q1').deleted_at);
  assert.equal((await app.archive.fetchServerTrash(A)).clients.length, 1);
  await app.offline.stageRestoreClient('c1', A);
  await app.offline.processQueue(A, { manual: true });
  assert.equal(row('q1').deleted_at, null);
  assert.equal(await app.offline.pendingCount(A), 0);
});

test('new features answer "unavailable" instead of failing', { skip }, async () => {
  const revisions = app.revisions.createRevisionsApi(me.api);
  assert.equal(await revisions.revisionsAvailable(), false);
  assert.equal(await app.followUps.createCommercialApi(me.api).snapshot(null), null);
  const catalog = await me.api.from('catalog_items').select('*');
  assert.equal(app.catalog.isCatalogUnavailable(catalog.error), true);
});

test('what a new feature queued without its migration is kept on the device and sent later', { skip }, async () => {
  const mine = (await app.db.getClientsWithQuotes(A))[0].quotes[0];
  await app.revisionOps.stageFinalizeQuote({ id: uuid(1), quote: mine, client: client('c1'), company: null, channel: 'pdf', sentAt: '2026-12-22T10:00:00Z' }, A);
  await app.offline.processQueue(A, { manual: true });
  assert.equal(await app.offline.pendingCount(A), 1, 'kept');
  // Independent work is not held back.
  await app.offline.stageClient(client('c2'), 'createClient', A);
  await app.offline.processQueue(A, { manual: true });
  assert.equal(rows("SELECT id FROM public.clients WHERE id = 'c2'").length, 1);
  assert.equal(await app.offline.pendingCount(A), 1);

  cluster.migrate(...versions().filter(v => v > '0003'));
  const entry = (await app.offline.peekQueue(A))[0];
  await app.offline.retryQueueEntry(entry.key, A);
  await app.offline.processQueue(A, { manual: true });
  assert.equal(await app.offline.pendingCount(A), 0);
  assert.equal(Number(cluster.sql('SELECT count(*) FROM public.quote_revisions')), 1);
});
