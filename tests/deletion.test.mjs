// #50: safe deletion. Undo window, customer deletion with its quotes (no
// orphans, locally or in the replay), conflicts with another tab. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { createDeferredDeletions, UNDO_WINDOW_MS } from '../src/domain/deferredDeletion.ts';
import { deleteClientConfirmation, deleteQuoteConfirmation } from '../src/domain/deleteConfirmation.ts';
import { quoteRevision } from '../src/domain/quoteRevision.ts';

const win = new EventTarget();
win.BroadcastChannel = globalThis.BroadcastChannel;
Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
const tails = new Map();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, locks: {
  request(name, options, callback) {
    const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
    tails.set(name, task.catch(() => {}));
    return task;
  },
} } });
let sent = [];
globalThis.__mylloTestSession = async () => true;
globalThis.__mylloTestRemote = async (type, ...args) => { sent.push([type, args[0]?.id ?? args[0]?.clientId ?? args[0]?.quoteId ?? args[0]]); };
globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
const output = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-remote-db',
    setup(b) {
      b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const verifyReplaySession = (...a) => globalThis.__mylloTestSession(...a);\nexport const getQuoteForRevisionCheck = (...a) => globalThis.__mylloTestProbe(...a);\n' +
          ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
            .map(name => `export const ${name} = (...a) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...a);`).join('\n'),
        loader: 'js',
      }));
    },
  }],
});
const url = 'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64');
const tabA = await import(url);
const tabB = await import(url + '#tab-b');
const quote = (id, patch = {}) => ({ id, date: '01/02/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost: 10, subject: 'Sintetico ' + id, customModules: [], ...patch });

// A manual clock: the undo window is verified without real waiting.
function clock() {
  let now = 0; const timers = new Map(); let next = 1;
  return {
    timers: {
      set: (cb, ms) => { const id = next++; timers.set(id, { at: now + ms, cb }); return id; },
      clear: id => timers.delete(id),
    },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.cb(); }
    },
  };
}

test('undo window: nothing is committed before it ends, undo commits nothing', async () => {
  const c = clock(); const committed = [];
  const d = createDeferredDeletions(UNDO_WINDOW_MS, c.timers);
  assert.equal(d.schedule('client:a', async () => { committed.push('a'); }), true);
  assert.equal(d.schedule('client:a', async () => { committed.push('dup'); }), false, 'one window per record');
  c.advance(UNDO_WINDOW_MS - 1);
  assert.deepEqual(committed, []);
  assert.equal(d.undo('client:a'), true);
  c.advance(UNDO_WINDOW_MS * 2);
  await Promise.resolve();
  assert.deepEqual(committed, [], 'undone: never staged');
  assert.equal(d.undo('client:a'), false);
  d.schedule('quote:q', async () => { committed.push('q'); });
  c.advance(UNDO_WINDOW_MS);
  await Promise.resolve();
  assert.deepEqual(committed, ['q']);
  assert.equal(d.undo('quote:q'), false, 'too late: already committed');
});

test('page hidden or closing: flush commits each pending deletion exactly once', async () => {
  const c = clock(); const committed = [];
  const d = createDeferredDeletions(UNDO_WINDOW_MS, c.timers);
  d.schedule('client:a', async () => { committed.push('a'); });
  d.schedule('quote:q', async () => { throw new Error('IDB failed'); });
  await d.flush();
  await d.flush();
  c.advance(UNDO_WINDOW_MS * 2);
  await Promise.resolve();
  assert.deepEqual(committed, ['a'], 'a failing commit does not block the others, nothing runs twice');
  assert.equal(d.size, 0);
});

test('customer confirmation names the object, the impact and the alternative', () => {
  const client = { info: { id: 'c', name: 'Rossi' }, quotes: Array.from({ length: 7 }, (_, i) => quote('q' + i, { quoteNumber: i < 6 ? `2026/${i + 1}` : undefined, subject: i === 0 ? 'Bagno' : undefined })) };
  const text = deleteClientConfirmation(client);
  assert.match(text.title, /Rossi/);
  assert.match(text.message, /7 preventivi/);
  assert.equal(text.details.length, 6);
  assert.match(text.details[0], /2026\/1.*Bagno/);
  assert.equal(text.details[5], 'e altri 2');
  assert.equal(text.alternativeLabel, 'Rivedi i preventivi');
  const empty = deleteClientConfirmation({ info: { id: 'e', name: 'Verdi' }, quotes: [] });
  assert.match(empty.message, /non ha preventivi/);
  assert.equal(empty.alternativeLabel, undefined);
  assert.match(deleteClientConfirmation({ ...client, quotes: [client.quotes[0]] }).message, /il suo preventivo/);
  assert.match(deleteQuoteConfirmation(client.quotes[0], 'Rossi').message, /annullare/);
});

test('customer with quotes: one transaction removes it and every child, replay deletes the customer last', async () => {
  const scope = 'del-client';
  await tabA.setUserScope(scope);
  await tabA.stageClient({ id: 'c1', name: 'Cliente' }, 'createClient', scope);
  await tabA.stageClient({ id: 'c2', name: 'Altro' }, 'createClient', scope);
  await tabA.stageNewQuote('c1', quote('q1'), scope);
  await tabA.stageNewQuote('c1', quote('q2'), scope);
  await tabA.stageNewQuote('c2', quote('q3'), scope);
  await tabA.stageDeleteClient('c1', scope);
  const left = await tabA.getAllClientsWithQuotes(scope);
  assert.deepEqual(left.map(c => [c.info.id, c.quotes.map(q => q.id)]), [['c2', ['q3']]], 'no orphan child, neighbours untouched');
  sent = [];
  assert.equal(await tabA.processQueue(scope), 'confirmed');
  const order = sent.map(([type, id]) => `${type}:${id}`);
  assert.ok(order.indexOf('createQuote:q1') < order.indexOf('deleteClient:c1'));
  assert.ok(order.indexOf('createQuote:q2') < order.indexOf('deleteClient:c1'));
  assert.equal(order.filter(entry => entry.startsWith('deleteClient')).length, 1);
  assert.equal(await tabA.pendingCount(scope), 0);
  await tabA.setUserScope(undefined);
});

test('undo restores the exact previous state: staging was never done, so a refresh keeps the records', async () => {
  const scope = 'del-undo';
  await tabA.setUserScope(scope);
  await tabA.stageClient({ id: 'c1', name: 'Cliente', createdAt: '2026-01-01T00:00:00.000Z' }, 'createClient', scope);
  await tabA.stageNewQuote('c1', quote('q1'), scope);
  for (const entry of await tabA.peekQueue(scope)) await tabA.clearQueueItem(entry.key, scope);
  const before = JSON.stringify(await tabA.getAllClientsWithQuotes(scope));
  const c = clock(); let staged = 0;
  const d = createDeferredDeletions(UNDO_WINDOW_MS, c.timers);
  d.schedule('client:c1', async () => { staged++; await tabA.stageDeleteClient('c1', scope); });
  d.undo('client:c1');
  c.advance(UNDO_WINDOW_MS);
  assert.equal(staged, 0);
  assert.equal(JSON.stringify(await tabA.getAllClientsWithQuotes(scope)), before);
  assert.equal(await tabA.pendingCount(scope), 0, 'no outbox entry');
  await tabA.setUserScope(undefined);
});

test('another tab: edits to a deleted customer’s quote and new quotes for it are refused, not resurrected', async () => {
  const scope = 'del-conflict';
  await tabA.setUserScope(scope);
  await tabB.setUserScope(scope);
  await tabA.stageClient({ id: 'c1', name: 'Cliente' }, 'createClient', scope);
  await tabA.stageNewQuote('c1', quote('q1'), scope);
  const base = quoteRevision(quote('q1'));
  await tabA.stageDeleteClient('c1', scope);
  const edit = await tabB.stageQuote('c1', quote('q1', { subject: 'Ancora aperto' }), scope, base).catch(error => error);
  assert.ok(edit instanceof tabB.QuoteConflictError);
  assert.equal(edit.deleted, true, 'explicit “deleted elsewhere” state, not a silent overwrite');
  const created = await tabB.stageNewQuote('c1', quote('q9'), scope).catch(error => error);
  assert.ok(created instanceof tabB.ClientMissingError);
  assert.deepEqual(await tabA.getAllClientsWithQuotes(scope), []);
  assert.deepEqual((await tabA.peekQueue(scope)).map(e => e.value.type), ['createClient', 'createQuote', 'deleteClient']);
  await tabA.setUserScope(undefined);
  await tabB.setUserScope(undefined);
});

test('offline deletion then a queued edit of a quote deleted elsewhere is blocked, never recreated', async () => {
  const scope = 'del-offline';
  await tabA.setUserScope(scope);
  navigator.onLine = false;
  try {
    const token = await tabA.getSnapshotToken(scope);
    const complete = clients => ({ complete: true, clients, counts: { clients: clients.length, quotes: clients.reduce((n, c) => n + c.quotes.length, 0) } });
    assert.equal(await tabA.replaceClientsAndQuotes(complete([{ info: { id: 'c1', name: 'Cliente' }, quotes: [quote('q1'), quote('q2')] }]), scope, () => true, token), true);
    await tabA.stageDeleteQuote('q2', scope);
    await tabA.stageQuote('c1', quote('q1', { subject: 'Modificato offline' }), scope, quoteRevision(quote('q1')));
    assert.equal(await tabA.pendingCount(scope), 2, 'both intents survive offline');
  } finally { navigator.onLine = true; }
  // Back online: the server no longer has q1 (deleted on another device).
  globalThis.__mylloTestProbe = async () => null;
  sent = [];
  try {
    assert.equal(await tabA.processQueue(scope), 'error');
    assert.deepEqual(sent, [['deleteQuote', 'q2']]);
    assert.equal((await tabA.queueStatus(scope)).blockedOperations[0].reason, 'not-found');
  } finally {
    globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
    await tabA.setUserScope(undefined);
  }
});

test('remote customer deletion removes the quotes first and the customer last, and stops on an uncertain failure', async () => {
  const compiled = await build({
    entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
    plugins: [{
      name: 'stub-data-api',
      setup(b) {
        b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
        b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: 'export const dataApi = { from: (...a) => globalThis.__fakeDataApi(...a) }; export const neonAuth = {};', loader: 'js',
        }));
      },
    }],
  });
  const db = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
  const calls = [];
  let quotesFail = null;
  globalThis.__fakeDataApi = table => ({ delete: () => ({ match: filter => {
    calls.push([table, filter]);
    const result = table === 'quotes' && quotesFail ? { error: quotesFail } : { data: [{ id: 'c1' }] };
    return Object.assign(Promise.resolve(result), { select: async () => result });
  } }) });
  await db.deleteClient('c1', 'u1');
  assert.deepEqual(calls, [['quotes', { client_id: 'c1', user_id: 'u1' }], ['clients', { id: 'c1', user_id: 'u1' }]]);
  calls.length = 0;
  quotesFail = { status: 503, message: 'unavailable' };
  await assert.rejects(db.deleteClient('c1', 'u1'));
  assert.deepEqual(calls.map(c => c[0]), ['quotes'], 'the customer is never deleted after an uncertain quote deletion');
  delete globalThis.__fakeDataApi;
});
