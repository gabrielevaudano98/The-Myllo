// #68 (c): down migrations latest→0004 on a database full of synthetic data of every feature.
// Documents, customers and settings survive unchanged; the lists below are what each down destroys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after, before } from 'node:test';
import { clusterSkip, migrationFile, startCluster, versions } from './helpers/cluster.mjs';
import { makeDataApi } from './helpers/dataApi.mjs';
import { browser, loadBuild, releaseSkip } from './helpers/builds.mjs';
import { client, EXTENSIONS, quote, uuid } from './helpers/data.mjs';

const skip = clusterSkip;
const A = 'compat-c';
const M = 'compat-c-member';
let cluster, me, app;

// What docs/ROLLBACK.md documents; the test keeps the two in step.
const DESTROYS = {
  '0020': [], // only the function and the event kinds; states and events stay
  '0019': ['workspace_counters.prefix', 'workspace_counters.layout', 'workspace_counters.separator', 'workspace_counters.digits', 'workspace_counters.restart', 'workspace_counters.period'],
  '0018': ['push_devices', 'notification_log', 'quote_status.follow_up_assignee'],
  '0017': ['client_notes'],
  '0016': ['work_sites'],
  '0015': [], // only the RPC; stored PDF keys and files stay
  '0014': [], // only what the customer page receives
  '0013': ['workspace_agreements'],
  '0012': ['attachment_purge_queue'],
  '0011': ['quote_status.follow_up_on'],
  '0010': [], // derived columns only, rebuilt by applying it again
  '0009': ['quote_delivery_events', 'myllo_send_attempts'],
  '0008': ['quote_shares', 'quote_responses', 'public_throttle'],
  '0007': ['catalog_items', 'quote_templates'],
  '0006': ['attachments'],
  '0005': ['quote_status', 'quote_revisions', 'quote_events', 'workspace_counters'],
  '0004': ['workspaces', 'workspace_members', 'workspace_invites', 'workspace_audit'],
};
const after004 = () => versions().filter(v => v >= '0004').reverse();
const documents = () => ({
  quotes: cluster.json('SELECT id, client_id, quote_number::text, quote_data FROM public.quotes ORDER BY id'),
  clients: cluster.json('SELECT id, name, address, deleted_at FROM public.clients ORDER BY id'),
  settings: cluster.json('SELECT settings FROM public.company_settings ORDER BY settings::text'),
});
const exists = name => {
  const [table, column] = name.split('.');
  return column
    ? cluster.sql(`SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}'`) === '1'
    : cluster.sql(`SELECT to_regclass('public.${table}') IS NOT NULL`) === 't';
};

before(async () => {
  if (skip) return;
  cluster = startCluster();
  cluster.migrate(...versions());
  me = browser(A);
  me.api = makeDataApi(cluster, () => me.userId);
  app = await loadBuild('current');
  await app.db.createClient(client('c1'), A);
  await app.db.createQuote('c1', quote('q1', { ...EXTENSIONS, pricing: { vat: { mode: 'rate', ratePct: 10 } } }), A);
  await app.db.upsertCompanySettings(A, { name: 'Impresa sintetica' });
  cluster.sql(`INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES ('ws_${A}', '${M}', 'member');`);
  cluster.as(M, `INSERT INTO public.quotes (id, client_id, user_id, workspace_id, quote_data) VALUES ('q-member', 'c1', '${M}', 'ws_${A}', '{"schemaVersion":1,"id":"q-member","rooms":[]}');`);
  cluster.as(A, `
    INSERT INTO public.catalog_items (id, workspace_id, user_id, name, unit, price_cents) VALUES ('${uuid(1)}', 'ws_${A}', '${A}', 'Voce', 'm2', 100);
    INSERT INTO public.quote_templates (id, workspace_id, user_id, name, quote_type, payload) VALUES ('${uuid(2)}', 'ws_${A}', '${A}', 'Modello', 'INTERNI', '{}');
    INSERT INTO public.work_sites (id, user_id, client_id, name) VALUES ('${uuid(6)}', '${A}', 'c1', 'Cantiere');
    INSERT INTO public.client_notes (id, user_id, client_id, body) VALUES ('${uuid(7)}', '${A}', 'c1', 'Nota');
    SELECT public.myllo_push_save('https://fcm.googleapis.com/fcm/send/compat', repeat('A', 87), repeat('B', 22));
    INSERT INTO public.attachments (id, workspace_id, quote_id, kind, mime, bytes, sha256) VALUES ('${uuid(3)}', 'ws_${A}', 'q1', 'site', 'image/jpeg', 10, repeat('a', 64));
    SELECT public.myllo_record_revision('${uuid(4)}', 'q1', 'pdf', '1', '{"subject":"inviato","clientKind":"consumer"}'::jsonb, '{}'::jsonb, 'myllo-pdf-1',
      p_company_snapshot => '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}');
    SELECT public.myllo_accept_agreement('ws_${A}', 'v1', repeat('c', 64), '{"name":"Ditta","address":"Via Roma 1","vat":"01234567890","email":"info@ditta.example"}');
    SELECT public.myllo_create_share('${uuid(4)}', '${uuid(5)}', repeat('b', 64), now() + interval '10 days');
    SELECT public.myllo_set_follow_up('q1', current_date + 3, false);`);
  cluster.sql(`
    INSERT INTO public.quote_responses (id, workspace_id, quote_id, revision_id, share_id, kind, signer_name, message)
      SELECT gen_random_uuid(), workspace_id, quote_id, revision_id, id, 'question', 'Cliente', 'Domanda sintetica' FROM public.quote_shares;
    INSERT INTO public.public_throttle (key, window_start, hits) VALUES ('i:compat', now(), 1);
    INSERT INTO public.myllo_send_attempts (workspace_id) VALUES ('ws_${A}');
    INSERT INTO public.quote_delivery_events (event_id, provider_message_id, status, occurred_at) VALUES ('evt-1', 're-1', 'delivered', now());
    INSERT INTO public.notification_log (user_id, item, due, workspace_id) VALUES ('${A}', 'note:x', '2026-01-01', 'ws_${A}');`);
});
after(() => cluster?.stop());

test('only the destructive downs are marked DISTRUTTIVO', { skip }, () => {
  for (const version of after004()) {
    const marked = readFileSync(migrationFile(version, true), 'utf8').startsWith('-- DISTRUTTIVO');
    assert.equal(marked, DESTROYS[version].length > 0, `${version}: marker and list disagree`);
  }
});

test('0005 down refuses when two companies already share a number, and changes nothing', { skip }, () => {
  cluster.sql("SELECT set_config('app.uid', '', false)");
  cluster.as('compat-other', "INSERT INTO public.clients (id, user_id, name) VALUES ('c-other', 'compat-other', 'Altro'); INSERT INTO public.quotes (id, client_id, user_id) VALUES ('q-other', 'c-other', 'compat-other');");
  const before = documents();
  assert.throws(() => cluster.revert('0005'), /0005 down/);
  assert.deepEqual(documents(), before);
  for (const name of DESTROYS['0005']) assert.ok(exists(name), name);
  // Synthetic second company removed so that the full chain below can be proven.
  cluster.sql("DELETE FROM public.quotes WHERE id = 'q-other'; DELETE FROM public.clients WHERE id = 'c-other'");
});

test('down latest→0004: each step destroys exactly its own data, never a document', { skip }, () => {
  const before = documents();
  for (const version of after004()) {
    for (const name of DESTROYS[version]) {
      assert.ok(exists(name), `${version}: ${name} missing before`);
      // Invites are off and no workspace was deleted: those two tables are empty here.
      if (!name.includes('.') && !['workspace_invites', 'attachment_purge_queue'].includes(name)) assert.ok(Number(cluster.sql(`SELECT count(*) FROM public.${name}`)) > 0, `${name}: no synthetic row`);
    }
    cluster.revert(version);
    for (const name of DESTROYS[version]) assert.ok(!exists(name), `${version}: ${name} still there`);
    assert.deepEqual(documents(), before, `documents changed by ${version} down`);
  }
  assert.equal(cluster.sql("SELECT user_id FROM public.quotes WHERE id = 'q-member'"), A, 'collaborator rows return to the Titolare');
});

test('after the downs, 0.0.3 and the current build read and write; roll forward keeps everything', { skip: skip || releaseSkip }, async () => {
  const old = await loadBuild('0.0.3');
  const found = (await old.db.getClientsWithQuotes(A))[0];
  assert.deepEqual([...found.quotes, ...(found.unreadableQuotes ?? [])].map(q => q.id).sort(), ['q-member', 'q1']);
  await old.db.createQuote('c1', quote('q-after'), A);
  const fresh = await loadBuild('current');
  assert.equal((await fresh.db.getClientsWithQuotes(A))[0].quotes.length, 3);
  const before = documents();
  cluster.migrate(...versions().filter(v => v >= '0004'));
  assert.deepEqual(documents(), before);
  assert.equal(cluster.sql("SELECT count(*) FROM public.quotes WHERE workspace_id <> 'ws_' || user_id"), '0');
});
