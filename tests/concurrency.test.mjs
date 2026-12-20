// #30: concurrent edits between tabs and devices, account switch with a
// pending replay, offline and expired session. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { checkRevision, quoteRevision } from '../src/domain/quoteRevision.ts';

const win = new EventTarget();
win.BroadcastChannel = globalThis.BroadcastChannel;
Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
const tails = new Map();
const fakeLocks = {
  request(name, options, callback) {
    const task = (tails.get(name) || Promise.resolve()).then(() => {
      if (options.signal?.aborted) throw options.signal.reason;
      return callback({ name });
    });
    tails.set(name, task.catch(() => {}));
    return task;
  },
};
const nav = { onLine: true, locks: fakeLocks };
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });

let sent = [];
let probes = [];
globalThis.__mylloTestSession = async () => true;
globalThis.__mylloTestRemote = async (type, ...args) => { sent.push([type, args[0]?.id ?? args[0]]); return type === 'createQuote' ? { quote_number: 7 } : undefined; };
globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
const output = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-remote-db',
    setup(b) {
      b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const verifyReplaySession = (...a) => globalThis.__mylloTestSession(...a);\n' +
          'export const getQuoteForRevisionCheck = (...a) => { globalThis.__probes?.push(a[0]); return globalThis.__mylloTestProbe(...a); };\n' +
          ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings']
            .map(name => `export const ${name} = (...a) => globalThis.__mylloTestRemote(${JSON.stringify(name)}, ...a);`).join('\n'),
        loader: 'js',
      }));
    },
  }],
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64');
const tabA = await import(moduleUrl);
const tabB = await import(moduleUrl + '#tab-b');

async function until(condition, label) {
  for (let i = 0; i < 400 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(condition(), `timed out waiting for ${label}`);
}
const reset = () => { sent = []; probes = []; globalThis.__probes = probes; };
const complete = clients => ({ complete: true, clients, counts: { clients: clients.length, quotes: clients.reduce((n, c) => n + c.quotes.length, 0) } });
const quote = (patch = {}) => ({ id: 'q1', date: '01/02/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost: 100, subject: 'Sintetico', customModules: [], ...patch });
const photo = { id: 'p1', name: 'foto.jpg', dataUrl: 'data:image/png;base64,AAAA' };

/** Seed one account with a server snapshot holding a single quote. */
async function seedFromServer(mod, scope, serverQuote = quote()) {
  await mod.setUserScope(scope);
  const token = await mod.getSnapshotToken(scope);
  assert.equal(await mod.replaceClientsAndQuotes(complete([{ info: { id: 'c1', name: 'Cliente sintetico' }, quotes: [structuredClone(serverQuote)] }]), scope, () => true, token), true);
}

test('revision ignores storage form: photo bytes, number, key order and server sanitisation', () => {
  const editor = quote({ quoteNumber: '12', rooms: [{ id: 'r1', name: 'Sala', referencePhotos: [photo] }], renderingPhotos: [{ id: 'x', dataUrl: 'data:,1', description: 'Vista' }] });
  const stored = { ...editor, quoteNumber: undefined, rooms: [{ id: 'r1', name: 'Sala', referencePhotos: [{ id: 'p1', name: 'foto.jpg', blobRef: 'hash' }] }], renderingPhotos: [{ id: 'x', blobRef: 'h2', description: 'Vista' }] };
  const server = JSON.parse(JSON.stringify({ schemaVersion: 1, ...Object.fromEntries(Object.entries(editor).reverse()), rooms: [{ referencePhotos: [{ name: 'foto.jpg', id: 'p1' }], name: 'Sala', id: 'r1' }] }));
  assert.equal(quoteRevision(stored), quoteRevision(editor));
  assert.equal(quoteRevision(server), quoteRevision(editor));
  assert.equal(quoteRevision(quote({ rooms: [{ id: 'r', referencePhotos: [] }] })), quoteRevision(quote({ rooms: [{ id: 'r' }] })));
  assert.notEqual(quoteRevision(quote({ subject: 'Altro' })), quoteRevision(quote()));
  assert.notEqual(quoteRevision(quote({ discount: 5 })), quoteRevision(quote()));
  assert.equal(quoteRevision(null), null);
});

test('checkRevision: base, idempotent retry, missing and legacy entries', () => {
  const base = quoteRevision(quote());
  assert.equal(checkRevision(base, quote(), quote({ subject: 'Nuovo' })), 'ok');
  assert.equal(checkRevision(base, quote({ subject: 'Altro dispositivo' }), quote({ subject: 'Nuovo' })), 'conflict');
  assert.equal(checkRevision(base, quote({ subject: 'Nuovo' }), quote({ subject: 'Nuovo' })), 'ok', 'lost acknowledgement');
  assert.equal(checkRevision(base, null, quote(), false), 'missing');
  assert.equal(checkRevision(undefined, quote({ subject: 'Altro' }), quote()), 'ok', 'no base recorded: legacy behaviour');
});

test('two tabs: the second save of a stale copy is refused, never silently overwrites', async () => {
  const scope = 'two-tabs';
  await seedFromServer(tabA, scope);
  await tabB.setUserScope(scope);
  const loaded = quoteRevision(quote());
  assert.equal(await tabB.getStoredQuoteRevision('q1', scope), loaded);
  const changed = new Promise(resolve => win.addEventListener('myllo:records-changed', resolve, { once: true }));
  await tabA.stageQuote('c1', quote({ subject: 'Scheda A' }), scope, loaded);
  await changed; // tab B is told to reload its copy from IDB
  const refused = await tabB.stageQuote('c1', quote({ subject: 'Scheda B' }), scope, loaded).catch(error => error);
  assert.ok(refused instanceof tabB.QuoteConflictError);
  assert.equal(refused.deleted, false);
  assert.equal(refused.current, quoteRevision(quote({ subject: 'Scheda A' })));
  const [client] = await tabA.getAllClientsWithQuotes(scope);
  assert.equal(client.quotes[0].subject, 'Scheda A', 'tab A version kept');
  const queue = await tabA.peekQueue(scope);
  assert.deepEqual(queue.map(e => e.value.payload.quote.subject), ['Scheda A']);
  // Explicit overwrite: B presents the revision it was shown in the conflict.
  await tabB.stageQuote('c1', quote({ subject: 'Scheda B' }), scope, refused.current);
  assert.equal((await tabA.getAllClientsWithQuotes(scope))[0].quotes[0].subject, 'Scheda B');
  // A same-tab save chain (baseline advanced after each save) is never a conflict.
  await tabB.stageQuote('c1', quote({ subject: 'Scheda B2' }), scope, quoteRevision(quote({ subject: 'Scheda B' })));
  await tabA.setUserScope(undefined);
  await tabB.setUserScope(undefined);
});

test('a quote deleted in another tab is not resurrected by a stale editor', async () => {
  const scope = 'tab-delete';
  await seedFromServer(tabA, scope);
  await tabB.setUserScope(scope);
  await tabA.stageDeleteQuote('q1', scope);
  const refused = await tabB.stageQuote('c1', quote({ subject: 'Ancora aperto' }), scope, quoteRevision(quote())).catch(error => error);
  assert.ok(refused instanceof tabB.QuoteConflictError);
  assert.equal(refused.deleted, true);
  assert.deepEqual((await tabA.getAllClientsWithQuotes(scope))[0].quotes, []);
  assert.deepEqual((await tabA.peekQueue(scope)).map(e => e.value.type), ['deleteQuote']);
  await tabA.setUserScope(undefined);
  await tabB.setUserScope(undefined);
});

test('two devices: a server copy changed elsewhere blocks the replay as a conflict', async () => {
  const scope = 'two-devices';
  reset();
  await seedFromServer(tabA, scope);
  await tabA.stageQuote('c1', quote({ subject: 'Questo dispositivo' }), scope, quoteRevision(quote()));
  const [entry] = await tabA.peekQueue(scope);
  assert.equal(entry.value.base, quoteRevision(quote()), 'edit records the server revision it builds on');
  globalThis.__mylloTestProbe = async () => quote({ subject: 'Altro dispositivo' });
  assert.equal(await tabA.processQueue(scope), 'error');
  assert.deepEqual(sent, [], 'server copy not overwritten');
  const status = await tabA.queueStatus(scope);
  assert.equal(status.blocked, 1);
  assert.equal(status.blockedOperations[0].reason, 'conflict');
  assert.equal(status.blockedOperations[0].revisionConflict, true);
  // A further local edit of the same quote keeps the conflict (same base).
  await tabA.stageQuote('c1', quote({ subject: 'Questo dispositivo 2' }), scope, quoteRevision(quote({ subject: 'Questo dispositivo' })));
  assert.equal(await tabA.processQueue(scope), 'error');
  assert.deepEqual(sent, []);
  // The user explicitly chooses to overwrite: the base check is dropped.
  const [blocked] = await tabA.peekQueue(scope);
  assert.equal(await tabA.retryQueueEntry(blocked.key, scope), true);
  reset();
  assert.equal(await tabA.processQueue(scope, { manual: true }), 'confirmed');
  assert.deepEqual(sent, [['updateQuote', 'q1']]);
  assert.deepEqual(probes, [], 'explicit overwrite does not re-check');
  globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
  await tabA.setUserScope(undefined);
});

test('two devices: keeping the server copy discards only that quote’s queued edits', async () => {
  const scope = 'device-discard';
  reset();
  await seedFromServer(tabA, scope);
  await tabA.stageQuote('c1', quote({ subject: 'Locale' }), scope, quoteRevision(quote()));
  await tabA.stageClient({ id: 'c2', name: 'Indipendente' }, 'createClient', scope);
  globalThis.__mylloTestProbe = async () => quote({ subject: 'Server' });
  assert.equal(await tabA.processQueue(scope), 'error');
  assert.deepEqual(sent, [['createClient', 'c2']], 'independent work still replayed');
  const [blocked] = await tabA.peekQueue(scope);
  assert.equal(await tabA.discardConflictingEdit(blocked.key, scope), true);
  assert.equal(await tabA.pendingCount(scope), 0);
  assert.equal(await tabA.discardConflictingEdit(blocked.key, scope), false, 'only a conflicting edit can be discarded');
  globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
  await tabA.setUserScope(undefined);
});

test('lost acknowledgement, rebase of edits staged during upload, and remote deletion', async () => {
  const scope = 'device-rebase';
  reset();
  await seedFromServer(tabA, scope);
  const first = quote({ subject: 'Prima' });
  await tabA.stageQuote('c1', first, scope, quoteRevision(quote()));
  // The server already holds this exact payload (earlier response lost): allowed.
  let server = quote();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.__mylloTestProbe = async () => server;
  const remote = globalThis.__mylloTestRemote;
  globalThis.__mylloTestRemote = async (type, payload) => {
    sent.push([type, payload.subject]);
    if (payload.subject === 'Prima') await gate;
    server = structuredClone(payload);
  };
  try {
    const run = tabA.processQueue(scope);
    await until(() => sent.length > 0, 'upload');
    // Staged while "Prima" is in flight: same base, must be rebased on ack.
    await tabA.stageQuote('c1', quote({ subject: 'Seconda' }), scope, quoteRevision(first));
    release();
    assert.equal(await run, 'confirmed');
    assert.deepEqual(sent, [['updateQuote', 'Prima'], ['updateQuote', 'Seconda']], 'no false conflict after rebase');
    // Lost ack: the server already has the payload being retried.
    await tabA.stageQuote('c1', quote({ subject: 'Terza' }), scope, quoteRevision(quote({ subject: 'Seconda' })));
    server = quote({ subject: 'Terza' });
    sent = [];
    assert.equal(await tabA.processQueue(scope), 'confirmed');
    assert.deepEqual(sent, [['updateQuote', 'Terza']]);
    // Deleted on the other device: blocked as not found, never recreated.
    await tabA.stageQuote('c1', quote({ subject: 'Quarta' }), scope, quoteRevision(quote({ subject: 'Terza' })));
    globalThis.__mylloTestProbe = async () => null;
    sent = [];
    assert.equal(await tabA.processQueue(scope), 'error');
    assert.deepEqual(sent, []);
    assert.equal((await tabA.queueStatus(scope)).blockedOperations[0].reason, 'not-found');
  } finally {
    globalThis.__mylloTestRemote = remote;
    globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
    await tabA.setUserScope(undefined);
  }
});

test('account switch during a pending replay never writes or shows the other account’s data', async () => {
  reset();
  await seedFromServer(tabA, 'account-a');
  await tabA.stageQuote('c1', quote({ subject: 'Solo A' }), 'account-a', quoteRevision(quote()));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.__mylloTestProbe = async () => { await gate; return quote(); };
  const run = tabA.processQueue('account-a');
  await until(() => probes.length > 0, 'probe');
  await tabA.setUserScope('account-b');
  release();
  assert.equal(await run, 'unauthorized');
  assert.deepEqual(sent, [], 'no write after the scope changed');
  assert.deepEqual(await tabA.getAllClientsWithQuotes('account-b'), []);
  assert.equal(await tabA.pendingCount('account-b'), 0);
  assert.equal(await tabA.processQueue('account-a'), 'unauthorized', 'stale account cannot replay');
  await assert.rejects(tabA.stageQuote('c1', quote(), 'account-a'), /OFFLINE_SCOPE_CHANGED/);
  // Back on A, the edit is intact (not blocked) and replays normally.
  await tabA.setUserScope('account-a');
  const [entry] = await tabA.peekQueue('account-a');
  assert.equal(entry.value.payload.quote.subject, 'Solo A');
  assert.equal(entry.value.blocked, undefined);
  globalThis.__mylloTestProbe = async () => quote();
  assert.equal(await tabA.processQueue('account-a'), 'confirmed');
  assert.deepEqual(sent, [['updateQuote', 'q1']]);
  globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
  await tabA.setUserScope(undefined);
});

test('offline and expired session keep the edit without probing or blocking it', async () => {
  const scope = 'offline-expired';
  reset();
  await seedFromServer(tabA, scope);
  await tabA.stageQuote('c1', quote({ subject: 'Offline' }), scope, quoteRevision(quote()));
  nav.onLine = false;
  try { assert.equal(await tabA.processQueue(scope), 'offline'); } finally { nav.onLine = true; }
  assert.deepEqual(probes, []);
  // The session expires exactly while reading the server copy.
  globalThis.__mylloTestProbe = async () => { throw { status: 401, message: 'JWT expired' }; };
  assert.equal(await tabA.processQueue(scope), 'unauthorized');
  const [entry] = await tabA.peekQueue(scope);
  assert.equal(entry.value.blocked, undefined, 'expiry is not a conflict');
  assert.equal(entry.value.base, quoteRevision(quote()), 'base kept for the next attempt');
  assert.deepEqual(sent, []);
  globalThis.__mylloTestProbe = async () => { throw new Error('UNEXPECTED_REVISION_PROBE'); };
  await tabA.setUserScope(undefined);
});
