import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { createFakeDataApi } from './helpers/fakeDataApi.mjs';

// #37: contract tests of the repository layer (src/services/db.ts) against an in-memory fake of the
// Data API: no backend, synthetic data. They pin what the repository promises its callers.
const compiled = await build({
  entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(build) {
      build.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: `export const dataApi = { from: (...a) => globalThis.__fake.from(...a) };
          export const neonAuth = { getSession: async () => ({ data: null }) };`,
        loader: 'js',
      }));
    },
  }],
});
const db = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const info = (id, extra = {}) => ({ id, name: `Cliente ${id}`, address: 'Via Test 1', city: 'Roma', zip: '00100', province: 'RM', taxId: 'X', email: 'a@example.test', phone: '1', pdfLanguage: 'it', createdAt: '2026-01-01T00:00:00.000Z', ...extra });
const quote = (id, extra = {}) => ({ id, date: '01/01/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost: 100, customModules: [], ...extra });
const use = seed => { const fake = createFakeDataApi(seed); globalThis.__fake = fake; return fake; };

test('client round trip keeps account isolation and maps columns both ways', async () => {
  const fake = use({});
  await db.createClient(info('c1'), 'alice');
  await db.createClient(info('c2'), 'bob');
  const mine = await db.getClientsWithQuotes('alice');
  assert.deepEqual(mine.map(c => c.info.id), ['c1']);
  assert.equal(mine[0].info.taxId, 'X');
  assert.equal(fake.tables.clients[0].tax_id, 'X');
  assert.ok(fake.calls.filter(c => c.op === 'select' && c.table !== 'workspace_members').every(c => c.filters.some(([k, v]) => k === 'user_id' && v === 'alice')), 'reads are scoped to the owner');
});

test('a client row with missing optional columns still loads with historical defaults', async () => {
  use({ clients: [{ id: 'old', user_id: 'u', created_at: '2020-05-05T00:00:00.000Z' }] });
  const [client] = await db.getClientsWithQuotes('u');
  assert.equal(client.info.name, '');
  assert.equal(client.info.pdfLanguage, 'it');
  assert.equal(client.info.createdAt, '2020-05-05T00:00:00.000Z');
  assert.deepEqual(client.quotes, []);
});

test('quote create/update/delete only touch the owner’s rows and return the server number', async () => {
  const fake = use({});
  await db.createClient(info('c1'), 'alice');
  const created = await db.createQuote('c1', quote('q1'), 'alice');
  assert.deepEqual(created, { id: 'q1', quote_number: 1 });
  await assert.rejects(db.createQuote('c1', quote('q2'), 'bob'), error => error.code === 'PGRST116', 'another account cannot attach a quote to the client');
});

test('updating or deleting another account’s quote changes nothing', async () => {
  const fake = use({ quotes: [{ id: 'q1', client_id: 'c1', user_id: 'alice', quote_data: quote('q1') }] });
  await assert.rejects(db.updateQuote(quote('q1', { totalCost: 999 }), 'bob'), error => error.code === 'PGRST116');
  assert.equal(fake.tables.quotes[0].quote_data.totalCost, 100);
  assert.equal(await db.deleteQuote('q1', 'bob'), null);
  assert.equal(fake.tables.quotes.length, 1);
  assert.ok(await db.deleteQuote('q1', 'alice'));
  assert.equal(fake.tables.quotes.length, 0);
});

test('deleting a client removes its quotes first and reports a missing client as null', async () => {
  const fake = use({
    clients: [{ id: 'c1', user_id: 'alice' }],
    quotes: [{ id: 'q1', client_id: 'c1', user_id: 'alice', quote_data: quote('q1') }],
  });
  assert.equal(await db.deleteClient('nope', 'alice'), null);
  assert.ok(await db.deleteClient('c1', 'alice'));
  assert.equal(fake.tables.clients.length + fake.tables.quotes.length, 0);
});

test('a repeated quote creation acknowledges the existing record without duplicating it', async () => {
  const fake = use({});
  await db.createClient(info('c1'), 'alice');
  const first = await db.createQuote('c1', quote('q1'), 'alice');
  const again = await db.createQuote('c1', quote('q1'), 'alice');
  assert.deepEqual(again, first);
  assert.equal(fake.tables.quotes.length, 1);
});

test('transient and permanent remote failures keep the HTTP status for the retry policy', async () => {
  const fake = use({});
  fake.failures.set('clients.insert', { error: { message: 'slow down' }, status: 429 });
  await assert.rejects(db.createClient(info('c1'), 'alice'), error => error.status === 429 && error.message === 'slow down');
  fake.failures.set('clients.insert', { error: { code: '42501', message: 'rls' }, status: 403 });
  await assert.rejects(db.createClient(info('c1'), 'alice'), error => error.status === 403 && error.code === '42501');
});

test('stored quotes this version cannot read are kept untouched and read-only', async () => {
  const future = { id: 'q-future', schemaVersion: 99, rooms: [{ x: 1 }], extra: { keep: true } };
  const broken = 'not-an-object';
  const fake = use({
    clients: [{ id: 'c1', user_id: 'alice', created_at: '2026-01-01T00:00:00.000Z' }],
    quotes: [
      { id: 'q-ok', client_id: 'c1', user_id: 'alice', quote_data: { id: 'q-ok', totalCost: 5 }, quote_number: 7 },
      { id: 'q-f', client_id: 'c1', user_id: 'alice', quote_data: future },
      { id: 'q-b', client_id: 'c1', user_id: 'alice', quote_data: broken },
    ],
  });
  const [client] = await db.getClientsWithQuotes('alice');
  assert.deepEqual(client.quotes.map(q => [q.id, q.quoteNumber, q.totalCost]), [['q-ok', '7', 5]]);
  assert.deepEqual(client.unreadableQuotes.map(q => [q.id, q.reason]).sort(), [['q-b', 'invalid-shape'], ['q-future', 'future-version']]);
  const raw = client.unreadableQuotes.find(q => q.id === 'q-future').raw;
  assert.deepEqual(raw, future);
  assert.deepEqual(fake.tables.quotes[1].quote_data, future, 'the stored original is not rewritten');
});

test('company settings: missing row is null, upsert is per user and idempotent', async () => {
  const fake = use({});
  assert.equal(await db.getCompanySettings('alice'), null);
  await db.upsertCompanySettings('alice', { name: 'Impresa' });
  await db.upsertCompanySettings('alice', { name: 'Impresa 2' });
  await db.upsertCompanySettings('bob', { name: 'Altra' });
  assert.equal(fake.tables.company_settings.length, 2);
  assert.deepEqual(await db.getCompanySettings('alice'), { name: 'Impresa 2' });
});

test('malformed rows are reported by the boundary, never crash the archive or erase neighbours (#37)', async () => {
  use({
    clients: [
      { id: 'c1', user_id: 'u', name: 42, created_at: 'not-a-date' },
      { user_id: 'u', name: 'senza id' },
    ],
    quotes: [
      { id: 'q1', client_id: 'c1', user_id: 'u', quote_data: { id: 'q1', totalCost: 'oops' } },
      { id: 'q2', client_id: 'ghost', user_id: 'u', quote_data: { id: 'q2' } },
      { id: 'q3', user_id: 'u', quote_data: {} },
      { id: 'q4', client_id: 'c1', user_id: 'u', quote_data: { id: 'q4', future: { keep: 1 }, rooms: [] } },
    ],
  });
  const clients = await db.getClientsWithQuotes('u');
  assert.deepEqual(clients.map(c => c.info.id), ['c1']);
  assert.equal(clients[0].info.name, '42', 'wrong-typed column is repaired to text');
  assert.ok(!Number.isNaN(Date.parse(clients[0].info.createdAt)), 'bad date is repaired');
  assert.deepEqual(clients[0].quotes.map(q => q.id), ['q4']);
  assert.deepEqual(clients[0].unreadableQuotes.map(q => [q.id, q.reason]), [['q1', 'invalid-shape']]);
});

test('a failed read surfaces the remote error instead of returning an empty archive', async () => {
  const fake = use({});
  fake.failures.set('clients.select', { error: { message: 'boom' }, status: 503 });
  await assert.rejects(db.getClientsWithQuotes('u'), error => error.status === 503);
});
