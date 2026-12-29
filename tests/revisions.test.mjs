// Sent revisions and commercial state on the device (#56, #52; ADR 0012 §1, §3, §7).
// The real outbox (offline.ts), the real Data API adapters (db.ts, remote/revisions.ts) and the
// registered operations (outbox/revisionOps.ts) against the in-memory Data API. The 0005 RPCs are
// emulated with the same rules as database/migrations/0005_revisions_status.sql (proved there by
// database/tests/0005_revisions_status.sql): a revision is always recorded, `diverged` when the
// server copy differs; a transition writes quote_status only, never the quotes row.
// Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import 'fake-indexeddb/auto';
import { createFakeDataApi } from './helpers/fakeDataApi.mjs';

const win = new EventTarget();
Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
const tails = new Map();
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true, locks: { request(name, options, callback) { const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name })); tails.set(name, task.catch(() => {})); return task; } } },
  configurable: true,
});

let server;
let rpcCalls = [];
globalThis.__revDataApi = { from: (...a) => server.from(...a), rpc: (name, args) => rpc(name, args) };
globalThis.__revAuth = { getSession: async () => ({ data: null }) };
const output = await build({
  stdin: {
    contents: [
      "export * from './src/services/offline.ts';",
      "export * as db from './src/services/db.ts';",
      "export * as localStore from './src/services/localStore.ts';",
      "export * as ops from './src/services/outbox/revisionOps.ts';",
      "export * as shareOps from './src/services/outbox/shareOps.ts';",
      "export * as remote from './src/services/remote/revisions.ts';",
      "export * as snap from './src/domain/revisionSnapshot.ts';",
      "export * as registry from './src/services/outbox/registry.ts';",
      "export { fetchCompleteArchive } from './src/services/archiveSnapshot.ts';",
    ].join('\n'),
    resolveDir: process.cwd(), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{
    name: 'stub-neon-client',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...a) => globalThis.__revDataApi.from(...a), rpc: (...a) => globalThis.__revDataApi.rpc(...a) };\n' +
          'export const neonAuth = { getSession: (...a) => globalThis.__revAuth.getSession(...a) };',
        loader: 'js',
      }));
    },
  }],
});
const app = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
const { ops, snap, remote, localStore, registry } = app;

// ---- emulation of the 0005 RPCs on the fake tables --------------------------------------------
const refused = (code, message) => ({ data: null, error: { code, message }, status: 400 });
function rpc(name, args) {
  rpcCalls.push([name, structuredClone(args)]);
  const t = server.tables;
  t.quote_status ||= []; t.quote_revisions ||= []; t.quote_events ||= [];
  const quote = t.quotes.find(q => q.id === args.p_quote_id);
  if (!quote) return Promise.resolve({ data: null, error: { code: 'P0002', message: 'MYLLO_QUOTE_NOT_FOUND' }, status: 404 });
  let st = t.quote_status.find(s => s.quote_id === quote.id);
  if (!st) t.quote_status.push(st = { quote_id: quote.id, status: 'draft', status_by: null, last_sent_revision_id: null, archived_at: null });
  if (name === 'myllo_record_revision') {
    const existing = t.quote_revisions.find(r => r.id === args.p_revision_id);
    if (existing) return Promise.resolve({ data: { ...existing, status: st.status, replayed: true }, error: null, status: 200 });
    const snapshot = snap.stripBytes(args.p_quote_snapshot);
    const revision = {
      id: args.p_revision_id, quote_id: quote.id, revision_no: t.quote_revisions.filter(r => r.quote_id === quote.id).length + 1,
      quote_snapshot: snapshot, totals: args.p_totals, printed_ref: args.p_printed_ref, channel: args.p_channel,
      diverged: snap.quoteContentKey(quote.quote_data) !== snap.quoteContentKey(snapshot),
      number_pending: String(quote.quote_number ?? '') !== args.p_printed_ref, quote_number: quote.quote_number, sent_at: args.p_sent_at,
      valid_until: args.p_valid_until, pdf_object_key: args.p_pdf_object_key, created_by: 'device-user',
    };
    t.quote_revisions.push(revision);
    Object.assign(st, { status: 'sent', valid_until: args.p_valid_until, last_sent_revision_id: revision.id, last_sent_at: revision.sent_at, archived_at: null, reject_reason: null });
    return Promise.resolve({ data: { ...revision, status: 'sent', replayed: false }, error: null, status: 200 });
  }
  if (name === 'myllo_transition_quote') return Promise.resolve(applyTransition(st, args.p_action, 'device-user', args.p_revision_id, args.p_reason, args.p_event_id));
  return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'unknown function' }, status: 404 });
}
function applyTransition(st, action, actor, revisionId, reason, eventId) {
  const events = server.tables.quote_events ||= [];
  const done = replayed => ({ data: { ...st, replayed }, error: null, status: 200 });
  if (eventId && events.some(e => e.id === eventId)) return done(true);
  if (action === 'archive' || action === 'unarchive') { st.archived_at = action === 'archive' ? '2026-12-21T10:00:00Z' : null; return done(false); }
  const target = { accept: 'accepted', reject: 'rejected', send: 'sent', draft: 'draft' }[action];
  if (revisionId && revisionId !== st.last_sent_revision_id) return refused('MY409', 'MYLLO_REVISION_SUPERSEDED');
  if (st.status === target) return done(true);
  const offered = st.status === 'sent' || (st.status === 'draft' && st.last_sent_revision_id);
  if (actor === 'client' && !(['accepted', 'rejected'].includes(target) && offered)) return refused('MY409', 'MYLLO_TRANSITION_NOT_ALLOWED'); // 0020: only the customer is bound
  Object.assign(st, { status: target, status_by: actor, reject_reason: reason ?? null });
  events.push({ id: eventId ?? `e${events.length}`, kind: target, actor });
  return done(false);
}

// ---- fixtures ----------------------------------------------------------------------------------
const PNG = 'data:image/png;base64,' + 'A'.repeat(4000);
const HASH = 'a'.repeat(64);
const doc = (id, extra = {}) => ({
  id, date: '01/12/2026', createdAt: '2026-12-01T09:00:00.000Z', type: 'GENERICO', rooms: [], discount: 0, totalCost: 20, customModules: [],
  subject: 'Sintetico ' + id, workItems: [{ id: 'w1', name: 'Pittura', price: 10, billing: 'fixed', qty: 2 }], ...extra,
});
const client = { id: 'c1', name: 'Cliente sintetico', address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', createdAt: '2026-01-01T00:00:00.000Z' };
const company = { name: 'Ditta sintetica', address: '', city: '', vat: '', cf: '', email: '', phone: '', website: '', disclaimer: '', savedModules: [{ id: 'm', content: 'x' }], logo: { dataUrl: PNG, width: 10, height: 10, mime: 'image/png' } };
let scopeIndex = 0;
let uuidIndex = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++uuidIndex).padStart(12, '0')}`;

async function open(options = {}) {
  server = createFakeDataApi({
    clients: [{ id: 'c1', user_id: 'x', name: 'Cliente sintetico', created_at: '2026-01-01T00:00:00.000Z' }],
    quotes: [
      { id: 'q1', client_id: 'c1', user_id: 'x', quote_number: 1, quote_data: { ...doc('q1'), schemaVersion: 1 }, created_at: '2026-12-01T09:00:00.000Z' },
      { id: 'q2', client_id: 'c1', user_id: 'x', quote_number: 2, quote_data: { ...doc('q2'), schemaVersion: 1 }, created_at: '2026-12-02T09:00:00.000Z' },
    ],
  }, { migrated: true, ...options });
  rpcCalls = [];
  app.db.resetServerFeatures();
  const scope = `rev-owner-${++scopeIndex}`;
  globalThis.__revAuth.getSession = async () => ({ data: { user: { id: scope }, session: { userId: scope, expiresAt: '2099-01-01T00:00:00.000Z' } } });
  for (const table of Object.values(server.tables)) for (const r of table) r.user_id = scope;
  await app.setUserScope(scope);
  const archive = await app.fetchCompleteArchive(scope);
  assert.equal(await app.replaceClientsAndQuotes(archive, scope, () => true, await app.getSnapshotToken(scope)), true);
  return scope;
}
const localQuote = async (scope, id) => (await app.getAllClientsWithQuotes(scope)).flatMap(c => c.quotes).find(q => q.id === id);
const row = (table, id, key = 'id') => server.tables[table].find(r => r[key] === id);

// ---- tests ---------------------------------------------------------------------------------------
test('operations are registered once at startup, keyed on the quote so they replay after its edits', () => {
  ops.registerRevisionOperations(); // idempotent
  const payload = { id: uuid(), quoteId: 'q1', channel: 'pdf', printedRef: '1', quoteSnapshot: {}, totals: {} };
  assert.deepEqual(registry.operationKeys('finalizeQuote', payload), ['quote:q1']);
  assert.deepEqual(registry.operationKeys('transitionQuote', { eventId: uuid(), quoteId: 'q1', action: 'accept' }), ['quote:q1']);
  assert.equal(registry.operationKeys('transitionQuote', { eventId: uuid(), quoteId: 'q1', action: 'accept', reason: 'price' }), null, 'reason only on reject');
  assert.equal(registry.operationKeys('finalizeQuote', { ...payload, id: 'x' }), null, 'malformed payload is not interpretable');
});

test('offline finalize: the snapshot that left the device is recorded even though the server copy changed (diverged)', async () => {
  const scope = await open();
  const shared = { ...(await localQuote(scope, 'q1')), renderingPhotos: [{ id: 'r1', dataUrl: PNG, blobRef: HASH, description: 'Vista' }] };
  navigator.onLine = false;
  const { payload, revision } = await ops.stageFinalizeQuote({ id: uuid(), quote: shared, client, company, channel: 'whatsapp', sentAt: '2026-12-20T08:00:00.000Z' }, scope);
  assert.equal(revision.pending, true);
  assert.equal(revision.netCents, 2000, 'totals from the snapshot, in cents');
  const status = await localStore.getEntity(ops.STATUS_KIND, 'q1', scope);
  assert.equal(status.value.status, 'sent', 'optimistic «Inviato» while offline');
  // Meanwhile Laura edits the quote from the office PC.
  const q1 = row('quotes', 'q1');
  Object.assign(q1, { quote_data: { ...q1.quote_data, totalCost: 35, subject: 'Modificato dall’ufficio' }, revision: q1.revision + 1 });
  navigator.onLine = true;
  assert.equal(await app.processQueue(scope), 'confirmed');

  const [name, args] = rpcCalls.find(([n]) => n === 'myllo_record_revision');
  assert.equal(name, 'myllo_record_revision');
  assert.equal(args.p_revision_id, payload.id);
  assert.equal(args.p_channel, 'whatsapp');
  assert.equal(args.p_printed_ref, '1');
  assert.equal(args.p_valid_until, '2027-01-19');
  assert.doesNotMatch(JSON.stringify([args.p_quote_snapshot, args.p_company_snapshot, args.p_client_snapshot]), /data:image|blobRef/, 'no image bytes (R-12)');
  assert.equal(args.p_quote_snapshot.renderingPhotos[0].sha256, HASH, 'rendering kept as a reference');
  assert.equal(args.p_company_snapshot.savedModules, undefined);
  assert.equal(args.p_quote_snapshot.subject, 'Sintetico q1', 'the shared copy, not the server one');

  const recorded = row('quote_revisions', payload.id);
  assert.equal(recorded.diverged, true);
  assert.equal(recorded.revision_no, 1);
  assert.equal(row('quotes', 'q1').quote_data.subject, 'Modificato dall’ufficio', 'working copy untouched');
  const local = await localStore.getEntity(ops.REVISION_KIND, payload.id, scope);
  assert.equal(local.value.pending, false);
  assert.equal(local.value.revisionNo, 1);
  assert.equal(local.value.diverged, true);
  // Replay of the same registration (e.g. acknowledgement lost): same row, no duplicate.
  const again = await remote.recordRevision(payload);
  assert.equal(again.replayed, true);
  assert.equal(server.tables.quote_revisions.length, 1);
  await app.setUserScope(undefined);
});

test('a refused link ends as refused: it never blocks later changes or a new link of the same quote', async () => {
  const scope = await open();
  const { shareOps } = app;
  const quote = await localQuote(scope, 'q1');
  const created = [];
  let refuse = 'MYLLO_COMPANY_INCOMPLETE';
  const original = globalThis.__revDataApi.rpc;
  globalThis.__revDataApi.rpc = async (name, args) => {
    if (name !== 'myllo_create_share') return original(name, args);
    if (refuse) return { data: null, error: { code: refuse === 'MYLLO_INVALID_SHARE' ? '22023' : 'MY409', message: refuse }, status: 400 };
    created.push(args.p_share_id);
    return { data: { id: args.p_share_id, revision_id: args.p_revision_id, quote_id: 'q1', expires_at: '2027-01-15T23:00:00Z', replayed: false }, error: null, status: 200 };
  };
  const send = async () => {
    const { payload } = await ops.stageFinalizeQuote({ id: uuid(), quote, client, company, channel: 'link', sentAt: '2026-12-20T08:00:00.000Z' }, scope);
    const shareId = uuid();
    await shareOps.stageShare({ shareId, quoteId: 'q1', revisionId: payload.id, tokenHash: 'a'.repeat(64) }, scope);
    return shareId;
  };
  try {
    navigator.onLine = false;
    const first = await send();
    assert.deepEqual(await shareOps.shareActivation(first, scope), { state: 'pending' });
    navigator.onLine = true;
    assert.equal(await app.processQueue(scope), 'confirmed');
    assert.deepEqual(await shareOps.waitForShare(first, scope), { state: 'refused', code: 'MYLLO_COMPANY_INCOMPLETE' });
    assert.equal((await app.queueStatus(scope)).count, 0, 'nothing left behind');

    refuse = null;
    const second = await send();
    assert.equal(await app.processQueue(scope), 'confirmed');
    assert.deepEqual(await shareOps.waitForShare(second, scope), { state: 'active' });
    assert.deepEqual(created, [second]);

    // Entry blocked by an earlier build: released once, then it ends as refused.
    refuse = 'MYLLO_INVALID_SHARE';
    const third = await send();
    await app.processQueue(scope);
    assert.equal((await app.queueStatus(scope)).blocked, 1);
    refuse = 'MYLLO_CLIENT_KIND_REQUIRED';
    assert.equal(await shareOps.releaseBlockedShares(scope), 1);
    assert.equal(await app.processQueue(scope), 'confirmed');
    assert.deepEqual(await shareOps.shareActivation(third, scope), { state: 'refused', code: 'MYLLO_CLIENT_KIND_REQUIRED' });
    assert.equal((await app.queueStatus(scope)).count, 0);
  } finally { globalThis.__revDataApi.rpc = original; navigator.onLine = true; }
  await app.setUserScope(undefined);
});

test('a finalize queued after edits of the same quote waits for them (dependency key quote:<id>)', async () => {
  const scope = await open();
  const edited = { ...(await localQuote(scope, 'q1')), subject: 'Ritoccato prima di inviare' };
  await app.stageQuote('c1', edited, scope);
  await ops.stageFinalizeQuote({ id: uuid(), quote: edited, client, company, channel: 'pdf', sentAt: '2026-12-20T08:00:00.000Z' }, scope);
  const order = [];
  const original = globalThis.__revDataApi.rpc;
  globalThis.__revDataApi.rpc = (n, a) => { order.push(n); return original(n, a); };
  const from = globalThis.__revDataApi.from;
  globalThis.__revDataApi.from = (table) => { const b = from(table); const update = b.update; b.update = (...x) => { order.push(`update:${table}`); return update(...x); }; return b; };
  try { assert.equal(await app.processQueue(scope), 'confirmed'); }
  finally { globalThis.__revDataApi.rpc = original; globalThis.__revDataApi.from = from; }
  assert.deepEqual(order.filter(x => x === 'update:quotes' || x === 'myllo_record_revision'), ['update:quotes', 'myllo_record_revision']);
  assert.equal(server.tables.quote_revisions[0].diverged, false, 'edit synced first: the snapshot equals the server copy');
  await app.setUserScope(undefined);
});

test('the customer accepts from the link while the device has queued edits: no revision conflict (R-06)', async () => {
  let accepted = false;
  const scope = await open({
    beforeRun(call, tables) {
      // Worst moment: right after this device's revision check, before its conditioned write.
      if (!accepted && call.table === 'quotes' && call.op === 'update' && call.filters.some(([k]) => k === 'revision')) {
        accepted = true;
        const st = tables.quote_status.find(s => s.quote_id === 'q2');
        applyTransition(st, 'accept', 'client', st.last_sent_revision_id);
      }
    },
  });
  // q2 was sent (rev. 1) before; Marco keeps editing offline and also taps «Segna come accettato».
  const sentRevision = uuid();
  await remote.recordRevision(snap.buildRevision({ id: sentRevision, quote: await localQuote(scope, 'q2'), client, company: null, channel: 'link', sentAt: '2026-12-19T10:00:00.000Z' }));
  const st = row('quote_status', 'q2', 'quote_id');
  const remoteStatus = { quoteId: 'q2', status: st.status, lastSentRevisionId: st.last_sent_revision_id };
  assert.equal(remoteStatus.lastSentRevisionId, sentRevision);
  navigator.onLine = false;
  await app.stageQuote('c1', { ...(await localQuote(scope, 'q2')), subject: 'Modifica in coda' }, scope);
  await ops.stageTransition({ quoteId: 'q2', action: 'accept' }, remoteStatus, scope);
  navigator.onLine = true;
  assert.equal(await app.processQueue(scope), 'confirmed');
  assert.equal(accepted, true);
  const status = await app.queueStatus(scope);
  assert.equal(status.count, 0);
  assert.equal(row('quotes', 'q2').quote_data.subject, 'Modifica in coda', 'queued edit applied');
  assert.equal(row('quote_status', 'q2', 'quote_id').status, 'accepted');
  assert.equal(row('quote_status', 'q2', 'quote_id').status_by, 'client', 'the device tap is a replay of the same outcome');
  const localStatus = await localStore.getEntity(ops.STATUS_KIND, 'q2', scope);
  assert.equal(localStatus.value.status, 'accepted');
  assert.equal(localStatus.value.pending, false);
  await app.setUserScope(undefined);
});

test('control: if the acceptance touched the quotes row (rejected design), the same queued edit would conflict', async () => {
  let bumped = false;
  const scope = await open({
    beforeRun(call, tables) {
      if (!bumped && call.table === 'quotes' && call.op === 'update' && call.filters.some(([k]) => k === 'revision')) {
        bumped = true;
        const q = tables.quotes.find(r => r.id === 'q2');
        q.revision += 1; // what `quotes.status = 'accepted'` would have done through the 0003 trigger
      }
    },
  });
  await app.stageQuote('c1', { ...(await localQuote(scope, 'q2')), subject: 'Modifica in coda' }, scope);
  assert.equal(await app.processQueue(scope), 'error');
  assert.equal((await app.queueStatus(scope)).blockedOperations[0].revisionConflict, true);
  await app.setUserScope(undefined);
});

test('«Cambia stato»: a draft goes to rejected, sent and back to draft, each change reaches the server', async () => {
  const scope = await open();
  let state = null;
  for (const [action, status] of [['reject', 'rejected'], ['send', 'sent'], ['draft', 'draft']]) {
    ({ state } = await ops.stageTransition({ quoteId: 'q1', action }, state, scope));
    assert.equal(state.status, status);
    assert.equal(await app.processQueue(scope), 'confirmed');
    assert.equal(server.tables.quote_status.find(row => row.quote_id === 'q1').status, status);
  }
  await app.setUserScope(undefined);
});

test('a refused transition stays visible in the queue, never lost', async () => {
  const scope = await open();
  // The device saw a revision that is not the last sent one on the server.
  await ops.stageTransition({ quoteId: 'q1', action: 'accept' }, { quoteId: 'q1', status: 'sent', lastSentRevisionId: uuid() }, scope);
  assert.equal(await app.processQueue(scope), 'error');
  const status = await app.queueStatus(scope);
  assert.equal(status.blocked, 1);
  assert.equal(status.blockedOperations[0].type, 'transitionQuote');
  assert.equal(status.blockedOperations[0].label, 'Segna come accettato');
  await assert.rejects(ops.stageTransition({ quoteId: 'q1', action: 'accept', reason: 'price' }, { quoteId: 'q1', status: 'draft' }, scope), err => err.code === 'QUOTE_TRANSITION_NOT_ALLOWED');
  await app.setUserScope(undefined);
});

test('snapshot builder: no bytes, sanitized like the server copy, totals from the snapshot, size limit', () => {
  const working = doc('q9', {
    totalCost: 999, // stale stored total: the revision recomputes it
    rooms: [], renderingPhotos: [{ id: 'r1', dataUrl: PNG, blobRef: 'not-a-hash', description: 'x' }],
  });
  const built = snap.buildRevision({ id: uuid(), quote: working, client, company, channel: 'manual', sentAt: '2026-03-28T22:30:00Z', validityDays: 1 });
  assert.equal(built.totals.net, 2000);
  assert.equal(built.totals.gross, null, 'VAT not declared yet');
  assert.equal(built.validUntil, '2026-03-29', 'Italian day of the send + 1');
  assert.equal(built.numberPending, true);
  assert.equal(built.printedRef, 'Q9');
  assert.equal(built.quoteSnapshot.renderingPhotos[0].sha256, undefined, 'only real hashes are kept');
  assert.equal(JSON.stringify(built).includes('data:image'), false);
  assert.deepEqual(built.companySnapshot.logo, { mime: 'image/png', width: 10, height: 10 });
  // The server copy written by db.sanitizeQuoteForDb (photo bytes dropped, schemaVersion, number) compares equal.
  const room = { id: 'room', name: 'Cucina', referencePhotos: [{ id: 'p1', name: 'a.jpg', dataUrl: PNG }], extras: [] };
  const withRoom = doc('q8', { rooms: [room, { id: 'empty', name: 'Bagno', referencePhotos: [], extras: [] }] });
  const serverCopy = { ...withRoom, schemaVersion: 1, rooms: [{ ...room, referencePhotos: [{ id: 'p1', name: 'a.jpg' }] }, { id: 'empty', name: 'Bagno', extras: [] }] };
  assert.equal(snap.quoteContentKey(snap.quoteSnapshot(withRoom)), snap.quoteContentKey(serverCopy));
  assert.equal(snap.hasUnsentChanges(snap.quoteSnapshot(withRoom), withRoom), false);
  assert.equal(snap.hasUnsentChanges(snap.quoteSnapshot(withRoom), { ...withRoom, subject: 'Cambiato' }), true);
  assert.throws(() => snap.buildRevision({ id: uuid(), quote: doc('big', { notes: 'x'.repeat(600_000) }), client, company: null, channel: 'pdf', sentAt: '2026-12-20T08:00:00Z' }),
    err => err.code === 'REVISION_SNAPSHOT_TOO_LARGE');
  assert.throws(() => snap.buildRevision({ id: 'not-a-uuid', quote: working, client, company, channel: 'pdf', sentAt: '2026-12-20T08:00:00Z' }), err => err.code === 'REVISION_INVALID');
});

test('remote adapter: 0005 error codes and availability probe', async () => {
  assert.equal(remote.isSchemaDowngrade({ code: 'MY426', message: 'MYLLO_SCHEMA_DOWNGRADE' }), true);
  assert.equal(remote.isRevisionSuperseded({ code: 'MY409', message: 'MYLLO_REVISION_SUPERSEDED' }), true);
  assert.equal(remote.isRevisionsUnavailable({ code: 'PGRST205' }), true);
  const missing = remote.createRevisionsApi({ from: () => { const q = { select: () => q, limit: () => Promise.resolve({ data: null, error: { code: 'PGRST205' }, status: 404 }) }; return q; }, rpc: async () => ({}) });
  assert.equal(await missing.revisionsAvailable(), false);
  const failing = remote.createRevisionsApi({ from: () => { const q = { select: () => q, limit: () => Promise.resolve({ data: null, error: { message: 'down' }, status: 503 }) }; return q; }, rpc: async () => ({}) });
  await assert.rejects(failing.revisionsAvailable(), err => err.status === 503);
});

test('remote adapter: statuses carry the number of the last sent revision', async () => {
  const data = {
    quote_status: [{ quote_id: 'q1', status: 'sent', valid_until: '2027-01-19', last_sent_revision_id: 'r2', last_sent_at: '2026-12-20T08:00:00Z', status_by: 'u' }],
    quote_revisions: [{ id: 'r1', revision_no: 1 }, { id: 'r2', revision_no: 2 }],
  };
  const api = remote.createRevisionsApi({
    from(table) {
      let ids = null;
      const q = { select: () => q, in: (_c, values) => { ids = values; return q; }, then: (ok, ko) => Promise.resolve({
        data: data[table].filter(r => !ids || ids.includes(r.quote_id ?? r.id)), error: null, status: 200 }).then(ok, ko) };
      return q;
    },
    rpc: async () => ({}),
  });
  const states = await api.getStatuses(['q1', 'q3']);
  assert.equal(states.get('q1').lastSentRevisionNo, 2);
  assert.equal(states.get('q1').validUntil, '2027-01-19');
  assert.equal(states.has('q3'), false, 'absent row = draft, decided by the caller');
  assert.equal((await api.getStatuses([])).size, 0);
});

// ---- slot components (not mounted yet): static render of the states the redesign will show ----
const ui = await (async () => {
  // Components only; React comes from node_modules (its node build exits cleanly).
  const built = await build({
    stdin: {
      contents: [
        "export { QuoteStatusChip } from '../src/components/QuoteStatusChip.tsx';",
        "export { QuoteRevisions, RevisionEditNotice } from '../src/components/QuoteRevisions.tsx';",
      ].join('\n'),
      resolveDir: new URL('.', import.meta.url).pathname, loader: 'ts',
    },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent', jsx: 'automatic', loader: { '.css': 'empty' },
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'lucide-react'],
  });
  mkdirSync(new URL('../node_modules/.cache/', import.meta.url).pathname, { recursive: true });
  const dir = mkdtempSync(join(new URL('../node_modules/.cache/', import.meta.url).pathname, 'revision-ui-'));
  const file = join(dir, 'components.mjs');
  writeFileSync(file, built.outputFiles[0].text);
  try {
    const [components, server, react] = await Promise.all([import(file), import('react-dom/server'), import('react')]);
    return { ...components, renderToStaticMarkup: server.renderToStaticMarkup, createElement: react.createElement };
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();
const html = (component, props) => ui.renderToStaticMarkup(ui.createElement(component, props));

test('QuoteStatusChip: null renders nothing; read-only rows are text; with actions it is a 44 px menu button', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  assert.equal(html(ui.QuoteStatusChip, { view: null }), '');
  const sent = { status: 'sent', expired: false, sentAt: '2026-12-16T18:00:00Z', unsentChanges: false, archived: false };
  const row = html(ui.QuoteStatusChip, { view: sent, size: 'sm', now });
  assert.match(row, /Inviato · 5 giorni fa/);
  assert.doesNotMatch(row, /<button/);
  const header = html(ui.QuoteStatusChip, { view: sent, onMark: () => {}, now });
  assert.match(header, /<button[^>]*aria-haspopup="menu"/);
  assert.match(header, /Inviato · 5 giorni fa/);
  const expired = html(ui.QuoteStatusChip, { view: { ...sent, expired: true, validUntil: '2026-12-15' }, now });
  assert.match(expired, /Scaduto il 15 dic/);
  assert.match(expired, /data-status="expired"/);
});

test('QuoteRevisions: never an empty title; rows in trade words; offline and error states; edit notice', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  for (const empty of [null, []]) assert.equal(html(ui.QuoteRevisions, { revisions: empty, showAuthor: false, onOpenPdf: () => {} }), '');
  const items = [
    { id: 'r2', revisionNo: 2, sentAt: '2026-12-12T09:00:00Z', channel: 'whatsapp', printedRef: '45', numberPending: false, netCents: 254000, grossCents: null, vatLabel: 'IVA esclusa', hasStoredPdf: true, sentByName: 'Laura' },
    { id: 'r1', revisionNo: 1, sentAt: '2026-12-01T09:00:00Z', channel: 'pdf', printedRef: 'A1B2C3', numberPending: true, netCents: 200000, grossCents: null, vatLabel: 'IVA esclusa', hasStoredPdf: false },
  ];
  const closed = html(ui.QuoteRevisions, { revisions: items, showAuthor: false, onOpenPdf: () => {}, now });
  assert.match(closed, /Versioni inviate \(2\)/);
  assert.match(closed, /aria-expanded="false"/);
  const open = html(ui.QuoteRevisions, { revisions: items, showAuthor: true, onOpenPdf: () => {}, defaultOpen: true, now });
  assert.match(open, /Versione 2/);
  assert.match(open, /Inviata il 12 dic · WhatsApp/);
  assert.match(open, /2\.540,00\s€ IVA esclusa/);
  assert.match(open, /inviata senza numero \(offline\)/);
  assert.match(open, /da Laura/);
  assert.match(open, /Apri PDF/);
  assert.doesNotMatch(open, /snapshot|revisione|rev\.|draft/i);
  assert.match(html(ui.QuoteRevisions, { revisions: 'offline', showAuthor: false, onOpenPdf: () => {}, count: 2, defaultOpen: true }), /quando torni online/);
  assert.match(html(ui.QuoteRevisions, { revisions: 'error', showAuthor: false, onOpenPdf: () => {}, onRetry: () => {}, count: 1, defaultOpen: true }), /Riprova/);
  assert.match(html(ui.QuoteRevisions, { revisions: null, count: 3, showAuthor: false, onOpenPdf: () => {} }), /Versioni inviate \(3\)/);

  assert.equal(html(ui.RevisionEditNotice, { view: null }), '');
  assert.equal(html(ui.RevisionEditNotice, { view: { status: 'sent', unsentChanges: false } }), '');
  assert.match(html(ui.RevisionEditNotice, { view: { status: 'sent', sentAt: '2026-12-12T09:00:00Z', lastSentRevisionNo: 1, unsentChanges: true }, now }),
    /Già inviato il 12 dic\. Il cliente ha ancora la versione 1: per fargli avere le modifiche invia di nuovo\./);
  assert.match(html(ui.RevisionEditNotice, { view: { status: 'accepted', lastSentRevisionNo: 1, unsentChanges: true } }),
    /Il cliente ha accettato la versione 1\. Le modifiche che fai adesso sono da mandargli di nuovo\./);
});
