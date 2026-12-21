// #29 second review: a create can reach Neon before its response reaches the
// device. End to end through the real outbox (offline.ts) and the real Data
// API adapter (db.ts) against an in-memory, owner-scoped server: commit then
// timeout then restart, reconciliation by identity + owner + content with no
// second numbering, a content conflict with explicit choices, and independent
// work that keeps syncing while the failed operation's dependants wait in
// order. Synthetic data only.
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

const OWNER = 'synthetic-owner';
let server;
let loseNextQuoteInsert = false;
const timeout = () => Object.assign(new Error('Synthetic request timed out'), { name: 'TimeoutError' });
// The Data API client: the in-memory server, plus a switch that commits the
// next quote insert and then loses its response (as a dropped connection would).
globalThis.__syncDataApi = {
  from(table) {
    const builder = server.from(table);
    const insert = builder.insert;
    builder.insert = payload => {
      insert(payload);
      if (table === 'quotes' && loseNextQuoteInsert) {
        loseNextQuoteInsert = false;
        const then = builder.then;
        builder.then = (resolve, reject) => then(() => { throw timeout(); }).then(resolve, reject);
      }
      return builder;
    };
    return builder;
  },
};
globalThis.__syncAuth = {
  getSession: async () => ({ data: { user: { id: OWNER }, session: { userId: OWNER, expiresAt: '2099-01-01T00:00:00.000Z' } } }),
};

const output = await build({
  entryPoints: ['src/services/offline.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-neon-client',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...a) => globalThis.__syncDataApi.from(...a) };\n' +
          'export const neonAuth = { getSession: (...a) => globalThis.__syncAuth.getSession(...a) };',
        loader: 'js',
      }));
    },
  }],
});
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64');
const firstRun = await import(moduleUrl);
// A second instance of the module on the same IndexedDB: the app after a
// reload/kill, or a second tab.
const afterRestart = await import(moduleUrl + '#restart');

const customer = (id, name) => ({ id, name, address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', pdfLanguage: 'it', createdAt: '2026-01-01T00:00:00.000Z' });
const quote = (id, patch = {}) => ({ id, date: '01/01/2026', createdAt: '2026-01-01T00:00:00.000Z', type: 'INTERNI', rooms: [], discount: 0, totalCost: 10, customModules: [], subject: 'Sintetico', ...patch });
const inserts = table => server.calls.filter(call => call.table === table && call.op === 'insert').length;
const storedQuote = async (mod, scope, id) => (await mod.getAllClientsWithQuotes(scope)).flatMap(c => c.quotes).find(q => q.id === id);

test('commit, lost response, restart: one record, the original number, later edit applied once (#29)', async () => {
  const scope = OWNER;
  server = createFakeDataApi();
  await firstRun.setUserScope(scope);
  await firstRun.stageClient(customer('c1', 'Cliente sintetico'), 'createClient', scope);
  await firstRun.stageNewQuote('c1', quote('q1'), scope);
  loseNextQuoteInsert = true;
  assert.equal(await firstRun.processQueue(scope), 'error');
  assert.equal(server.tables.quotes.length, 1, 'the insert committed on the server');
  const committedNumber = server.tables.quotes[0].quote_number;
  const [waiting] = await firstRun.peekQueue(scope);
  assert.equal(waiting.value.type, 'createQuote');
  assert.equal(waiting.value.blocked, undefined, 'an uncertain outcome is never parked as a rejection');
  // An edit made before the tab is killed waits behind the create (same key).
  await firstRun.stageQuote('c1', quote('q1', { subject: 'Modificato dopo il timeout' }), scope);
  await firstRun.setUserScope(undefined); // tab closed / killed

  await afterRestart.setUserScope(scope);
  assert.equal(await afterRestart.processQueue(scope, { manual: true }), 'confirmed');
  assert.equal(inserts('quotes'), 2, 'the replay did try the insert again…');
  assert.equal(server.tables.quotes.length, 1, '…but no second record exists');
  assert.equal(server.tables.quotes[0].quote_number, committedNumber, 'no second numbering');
  assert.equal(server.tables.quotes[0].quote_data.subject, 'Modificato dopo il timeout', 'the later edit applied after the create');
  assert.equal((await storedQuote(afterRestart, scope, 'q1')).quoteNumber, String(committedNumber), 'the device adopts the server number');
  assert.equal(await afterRestart.pendingCount(scope), 0);
  await afterRestart.setUserScope(undefined);
});

test('different content under the same id: blocked with a dedicated code, dependants wait, independent work syncs', async () => {
  const scope = OWNER;
  server = createFakeDataApi({
    clients: [{ id: 'c1', user_id: OWNER, name: 'Cliente sintetico' }],
    // An earlier, unconfirmed attempt committed and was then changed on another device.
    quotes: [{ id: 'q2', client_id: 'c1', user_id: OWNER, quote_number: 5, quote_data: { ...quote('q2', { subject: 'Cambiato altrove' }), schemaVersion: 1 } }],
  });
  await afterRestart.setUserScope(scope);
  await afterRestart.saveClient(customer('c1', 'Cliente sintetico'), scope);
  await afterRestart.stageNewQuote('c1', quote('q2'), scope);
  await afterRestart.stageQuote('c1', quote('q2', { subject: 'Dipendente' }), scope); // A's dependant
  await afterRestart.stageClient(customer('c3', 'Indipendente'), 'createClient', scope); // independent B
  assert.equal(await afterRestart.processQueue(scope), 'error');
  assert.deepEqual(server.tables.clients.map(c => c.id).sort(), ['c1', 'c3'], 'B synchronised');
  assert.equal(server.tables.quotes[0].quote_data.subject, 'Cambiato altrove', 'nothing overwritten silently');
  assert.equal(server.calls.filter(call => call.table === 'quotes' && call.op === 'update').length, 0, 'the dependant edit was not sent');
  const status = await afterRestart.queueStatus(scope);
  assert.equal(status.blocked, 1);
  assert.equal(status.held, 1, 'the dependant waits, in order');
  assert.equal(status.blockedOperations[0].type, 'createQuote');
  assert.equal(status.blockedOperations[0].reason, 'conflict');
  assert.equal(status.blockedOperations[0].contentConflict, true);
  assert.equal(status.blockedOperations[0].revisionConflict, undefined);
  const [entry] = await afterRestart.peekQueue(scope);
  assert.equal(entry.value.blocked.code, afterRestart.CREATE_CONTENT_CONFLICT);

  // Selective retry is the explicit choice "use my version": same record, same number.
  assert.equal(await afterRestart.retryQueueEntry(entry.key, scope), true);
  assert.equal((await afterRestart.peekQueue(scope))[0].value.overwrite, true);
  assert.equal(await afterRestart.processQueue(scope, { manual: true }), 'confirmed');
  assert.equal(server.tables.quotes.length, 1);
  assert.equal(server.tables.quotes[0].quote_number, 5, 'the number assigned at the first commit is kept');
  assert.equal(server.tables.quotes[0].quote_data.subject, 'Dipendente', 'then the dependant edit, in order');
  assert.equal((await storedQuote(afterRestart, scope, 'q2')).quoteNumber, '5');
  await afterRestart.setUserScope(undefined);
});

test('content conflict: "use the server version" drops the create and its later edits, nothing is written', async () => {
  const scope = OWNER;
  server = createFakeDataApi({
    clients: [{ id: 'c1', user_id: OWNER, name: 'Cliente sintetico' }],
    quotes: [{ id: 'q3', client_id: 'c1', user_id: OWNER, quote_number: 8, quote_data: { ...quote('q3', { subject: 'Server' }), schemaVersion: 1 } }],
  });
  await afterRestart.setUserScope(scope);
  await afterRestart.saveClient(customer('c1', 'Cliente sintetico'), scope);
  await afterRestart.stageNewQuote('c1', quote('q3'), scope);
  await afterRestart.stageQuote('c1', quote('q3', { subject: 'Locale' }), scope);
  assert.equal(await afterRestart.processQueue(scope), 'error');
  const [entry] = await afterRestart.peekQueue(scope);
  assert.equal(await afterRestart.discardConflictingEdit(entry.key, scope), true);
  assert.equal(await afterRestart.pendingCount(scope), 0);
  assert.equal(server.tables.quotes[0].quote_data.subject, 'Server');
  assert.equal(server.calls.filter(call => call.op === 'update').length, 0);
  await afterRestart.setUserScope(undefined);
});

test('a row with the same id owned by another account is never acknowledged nor offered for overwrite', async () => {
  const scope = OWNER;
  server = createFakeDataApi({
    clients: [{ id: 'c1', user_id: OWNER, name: 'Cliente sintetico' }],
    quotes: [{ id: 'q4', client_id: 'c-other', user_id: 'another-synthetic-owner', quote_number: 1, quote_data: quote('q4') }],
  });
  await afterRestart.setUserScope(scope);
  await afterRestart.saveClient(customer('c1', 'Cliente sintetico'), scope);
  await afterRestart.stageNewQuote('c1', quote('q4'), scope);
  assert.equal(await afterRestart.processQueue(scope), 'error');
  const status = await afterRestart.queueStatus(scope);
  assert.equal(status.blockedOperations[0].reason, 'conflict');
  assert.equal(status.blockedOperations[0].contentConflict, undefined, 'not this owner’s record: no overwrite choice');
  assert.equal((await storedQuote(afterRestart, scope, 'q4')).quoteNumber, undefined, 'no foreign number adopted');
  assert.equal(server.tables.quotes[0].user_id, 'another-synthetic-owner');
  await afterRestart.setUserScope(undefined);
});
