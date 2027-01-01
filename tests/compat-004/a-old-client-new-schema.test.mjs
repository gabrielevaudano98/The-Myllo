// #68 (a): the released 0.0.3 data layer (from git) against the schema migrated 0002→latest, on a
// local cluster: what a web rollback, an open old tab or a not-yet-updated device actually does.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { clusterSkip, startCluster, upTo, versions } from './helpers/cluster.mjs';
import { makeDataApi } from './helpers/dataApi.mjs';
import { browser, loadBuild, releaseSkip } from './helpers/builds.mjs';
import { client, EXTENSIONS, quote, uuid } from './helpers/data.mjs';

const skip = clusterSkip || releaseSkip;
const A = 'compat-a';
let cluster, me, old, current;
const row = id => cluster.json(`SELECT * FROM public.quotes WHERE id = '${id}'`)[0];
const find = (clients, id) => clients.flatMap(c => c.quotes).find(q => q.id === id);

before(async () => {
  if (skip) return;
  cluster = startCluster();
  cluster.migrate(...upTo('0003')); // production today
  me = browser(A);
  me.api = makeDataApi(cluster, () => me.userId);
  old = await loadBuild('0.0.3');
  // Data written by 0.0.3 before the migrations.
  await old.db.createClient(client('c1'), A);
  await old.db.createQuote('c1', quote('q1', EXTENSIONS), A);
  await old.db.createQuote('c1', quote('q2'), A);
  await old.db.upsertCompanySettings(A, { name: 'Impresa sintetica' });
  const beforeRows = cluster.json('SELECT id, quote_number::text, quote_data FROM public.quotes ORDER BY id');
  cluster.migrate(...versions().filter(v => v > '0003'));
  assert.deepEqual(cluster.json('SELECT id, quote_number::text, quote_data FROM public.quotes ORDER BY id'), beforeRows, 'migrations change no document');
  current = await loadBuild('current');
});
after(() => cluster?.stop());

test('0.0.3 reads the same archive and settings after the migrations', { skip }, async () => {
  const clients = await old.db.getClientsWithQuotes(A);
  assert.deepEqual(clients.map(c => c.info.id), ['c1']);
  assert.deepEqual(clients[0].quotes.map(q => q.id).sort(), ['q1', 'q2']);
  assert.deepEqual(find(clients, 'q1').futureExtension, EXTENSIONS.futureExtension);
  assert.equal((await old.db.getCompanySettings(A)).name, 'Impresa sintetica');
});

test('0.0.3 inserts without workspace_id land in the own workspace and keep numbering', { skip }, async () => {
  await old.db.createClient(client('c2'), A);
  const created = await old.db.createQuote('c2', quote('q3'), A);
  assert.equal(Number(created.quote_number), Math.max(Number(row('q1').quote_number), Number(row('q2').quote_number)) + 1);
  assert.equal(row('q3').workspace_id, `ws_${A}`);
  assert.equal(cluster.json("SELECT workspace_id FROM public.clients WHERE id = 'c2'")[0].workspace_id, `ws_${A}`);
  // Derived columns of 0010 are maintained for writes of the old build too.
  assert.equal(row('q3').schema_version, 1);
  assert.equal(row('q3').subject, 'Sintetico');
});

test('the send record written by the 0.0.3 API (no workspace_id) is still accepted', { skip }, async () => {
  const result = await me.api.from('quote_deliveries').insert({
    user_id: A, quote_id: 'q1', client_id: 'c1', provider: 'resend', provider_message_id: 'msg-1',
    idempotency_key: 'compat-key-1', document_sha256: 'a'.repeat(64), document_bytes: 1000, status: 'accepted',
  });
  assert.equal(result.error, null);
  assert.equal(cluster.sql("SELECT workspace_id FROM public.quote_deliveries WHERE idempotency_key = 'compat-key-1'"), `ws_${A}`);
});

test('0.0.3 edits keep the fields added later, update the settings, trash and restore', { skip }, async () => {
  const mine = find(await old.db.getClientsWithQuotes(A), 'q1');
  await old.db.updateQuote({ ...mine, subject: 'Modificato dalla 0.0.3' }, A, { expectedRevision: Number(row('q1').revision) });
  const stored = row('q1').quote_data;
  assert.equal(stored.subject, 'Modificato dalla 0.0.3');
  assert.deepEqual(stored.workSite, EXTENSIONS.workSite);
  assert.deepEqual(stored.futureExtension, EXTENSIONS.futureExtension);
  assert.equal(row('q1').subject, 'Modificato dalla 0.0.3');
  await old.db.upsertCompanySettings(A, { name: 'Impresa rinominata' });
  assert.equal((await old.db.getCompanySettings(A)).name, 'Impresa rinominata');
  await old.db.deleteClient('c2', A);
  assert.ok(row('q3').deleted_at, 'trashed with its customer');
  await old.db.restoreClient('c2', A);
  assert.equal(row('q3').deleted_at, null);
});

test('a schemaVersion 2 document is read-only for 0.0.3 and the guard refuses a downgrade (MY426)', { skip }, async () => {
  const mine = find(await current.db.getClientsWithQuotes(A), 'q2');
  await current.db.updateQuote({ ...mine, pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 } } }, A);
  const v2 = row('q2');
  assert.equal(v2.quote_data.schemaVersion, 2);

  const clients = await old.db.getClientsWithQuotes(A);
  assert.equal(find(clients, 'q2'), undefined, 'not editable in 0.0.3');
  const unreadable = clients.flatMap(c => c.unreadableQuotes ?? []);
  assert.equal(unreadable.length, 1, 'listed as not editable, not hidden');
  assert.equal(unreadable[0].id, 'q2');

  // An old tab that still holds the v1 copy tries to save it.
  const stale = quote('q2', { subject: 'Copia vecchia' });
  await assert.rejects(old.db.updateQuote(stale, A), error => error.code === 'MY426');
  assert.deepEqual(row('q2').quote_data, v2.quote_data, 'untouched');
});

test('an edit queued by 0.0.3 for a document that became v2 stays queued, never applied', { skip }, async () => {
  await old.offline.setUserScope(A);
  await old.offline.initDB(A);
  await old.offline.saveClient(client('c1'), A);
  const copy = quote('q4');
  await old.db.createQuote('c1', copy, A);
  await old.offline.saveQuote('c1', copy, A);
  navigator.onLine = false;
  await old.offline.stageQuote('c1', { ...copy, subject: 'Offline sulla 0.0.3' }, A);
  navigator.onLine = true;
  const mine = find(await current.db.getClientsWithQuotes(A), 'q4');
  await current.db.updateQuote({ ...mine, pricing: { vat: { mode: 'rate', ratePct: 10 } } }, A);

  assert.equal(await old.offline.processQueue(A, { manual: true }), 'error');
  assert.equal(row('q4').quote_data.schemaVersion, 2);
  assert.equal(row('q4').quote_data.subject, 'Sintetico');
  let entries = await old.offline.peekQueue(A);
  assert.equal(entries.length, 1, 'the edit is kept on the device');
  assert.equal(entries[0].value.payload.quote.subject, 'Offline sulla 0.0.3');
  // Even after «Riprova» (which drops the base) the server guard refuses it.
  await old.offline.retryQueueEntry(entries[0].key, A);
  await old.offline.processQueue(A, { manual: true });
  assert.equal(row('q4').quote_data.subject, 'Sintetico');
  entries = await old.offline.peekQueue(A);
  assert.equal(entries.length, 1);
  assert.ok(entries[0].value.blocked, 'blocked, not discarded');
});

const revise = (quoteId, n) => cluster.as(A, `SELECT public.myllo_record_revision('${uuid(n)}', '${quoteId}', 'pdf', '1', '{"subject":"inviato"}'::jsonb, '{}'::jsonb, 'myllo-pdf-1')`);
const revisions = quoteId => Number(cluster.sql(`SELECT count(*) FROM public.quote_revisions WHERE quote_id = '${quoteId}'`));

test('the 0.0.3 trash purge still works on quotes that already have sent revisions', { skip }, async () => {
  for (const [id, n] of [['q5', 5], ['q6', 6]]) {
    await old.db.createQuote('c2', quote(id), A);
    revise(id, n);
    await old.db.deleteQuote(id, A);
  }
  await old.db.purgeQuote('q5', A);
  assert.equal(row('q5'), undefined);
  assert.equal(revisions('q5'), 0, 'revisions go only with their quote');
  // Retention expiry, run by 0.0.3 when the trash is opened.
  await old.db.purgeExpiredTrash(A, Date.now() + 400 * 86_400_000);
  assert.equal(row('q6'), undefined);
  assert.equal(row('q4').deleted_at, null, 'live documents are not touched');
});

test('rollback limit: 0.0.3 does not show what a collaborator wrote (nothing is lost)', { skip }, async () => {
  cluster.sql(`INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('ws_${A}', 'compat-m', 'member')`);
  cluster.as('compat-m', `INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('q-member', 'c1', 'compat-m', 'ws_${A}', '{"schemaVersion":1,"id":"q-member","rooms":[]}')`);
  assert.equal(find(await old.db.getClientsWithQuotes(A), 'q-member'), undefined, '0.0.3 filters by user_id');
  assert.ok(find(await current.db.getClientsWithQuotes(A), 'q-member'), 'the current build shows it');
  assert.ok(row('q-member'));
});
