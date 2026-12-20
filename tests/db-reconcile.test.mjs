// #29 residual: a create can commit on Neon before its response reaches the
// device. The replay then fails with 23505 and must be reconciled by identity,
// owner and content, never renumbered, never silently overwritten.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { classifyRemoteError } from '../src/domain/syncRetry.ts';

const compiled = await build({
  entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(build) {
      build.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: `
          export const dataApi = { from: (...args) => globalThis.__fakeDataApi(...args) };
          export const neonAuth = { getSession: async () => ({ data: null }) };
        `,
        loader: 'js',
      }));
    },
  }],
});
const db = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const OWNER = 'synthetic-owner';
const duplicate = { code: '23505', message: 'duplicate key value violates unique constraint' };
// Not acknowledged: the original duplicate error, still a permanent conflict
// but not reported as a content mismatch of a visible own row.
const isOriginalDuplicate = error => error.code === '23505' && error.status === 409 &&
  error.reason === undefined && classifyRemoteError(error).kind === 'permanent';
const timeout = () => Object.assign(new Error('Synthetic request timed out'), { name: 'TimeoutError' });

// In-memory server with owner-scoped visibility (as RLS would apply). An
// insert may be told to commit and then lose its response.
function fakeServer() {
  const tables = { clients: new Map(), quotes: new Map() };
  const state = { inserts: 0, nextNumber: 41, loseNextResponse: false, tables };
  const visible = (table, filter) => {
    const row = tables[table].get(filter.id);
    if (!row) return null;
    return Object.entries(filter).every(([key, value]) => row[key] === value) ? row : null;
  };
  globalThis.__fakeDataApi = table => ({
    insert: payload => ({ select: () => ({ single: async () => {
      if (tables[table].has(payload.id)) return { status: 409, error: duplicate };
      state.inserts++;
      const row = JSON.parse(JSON.stringify(table === 'quotes'
        ? { ...payload, quote_number: state.nextNumber++, created_at: '2026-01-01T00:00:00+00:00' }
        : { ...payload, created_at: '2026-01-01T00:00:00+00:00' }));
      tables[table].set(payload.id, row);
      if (state.loseNextResponse) { state.loseNextResponse = false; throw timeout(); }
      return { data: row };
    } }) }),
    select: () => {
      const filter = {};
      const query = {
        eq: (key, value) => { filter[key] = value; return query; },
        match: values => { Object.assign(filter, values); return query; },
        single: async () => {
          const row = visible(table, filter);
          return row ? { data: row } : { status: 406, error: { code: 'PGRST116', message: 'no rows' } };
        },
      };
      return query;
    },
  });
  return state;
}

const clientInfo = (overrides = {}) => ({
  id: 'client-1', name: 'Rossi', address: 'Via Roma 1', city: 'Milano', zip: '20100', province: 'MI',
  taxId: '', email: 'rossi@example.invalid', phone: '', pdfLanguage: 'it', createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});
const quote = (overrides = {}) => ({
  id: 'quote-1', date: '01/01/2026', createdAt: '2026-01-01T00:00:00.000Z', type: 'interni',
  rooms: [{ id: 'r1', name: 'Cucina', referencePhotos: [{ id: 'p1', name: 'a.jpg', dataUrl: 'data:x' }] }],
  discount: 0, totalCost: 120, customModules: [], notes: undefined,
  ...overrides,
});

async function seedClient(server) {
  await db.createClient(clientInfo(), OWNER);
  server.inserts = 0;
}

function assertBlockingConflict(error) {
  const failure = classifyRemoteError(error);
  assert.equal(failure.kind, 'permanent');
  assert.equal(failure.reason, 'conflict');
  assert.equal(error.reason, 'content-mismatch');
  return true;
}

test('commit-then-timeout quote replay with identical payload is acknowledged with the original number', async () => {
  const server = fakeServer();
  await seedClient(server);
  server.loseNextResponse = true;
  await assert.rejects(db.createQuote('client-1', quote(), OWNER), error => classifyRemoteError(error).kind === 'transient');
  assert.equal(server.inserts, 1);
  const acked = await db.createQuote('client-1', quote(), OWNER);
  assert.deepEqual(acked, { id: 'quote-1', quote_number: 41 });
  assert.equal(server.inserts, 1, 'no second insert');
  assert.equal(server.nextNumber, 42, 'no second numbering');
});

test('quote replay whose server content differs is a blocking conflict, never acknowledged or overwritten', async () => {
  const server = fakeServer();
  await seedClient(server);
  await db.createQuote('client-1', quote({ totalCost: 999, subject: 'Altro dispositivo' }), OWNER);
  const before = JSON.stringify(server.tables.quotes.get('quote-1'));
  await assert.rejects(db.createQuote('client-1', quote(), OWNER), assertBlockingConflict);
  assert.equal(JSON.stringify(server.tables.quotes.get('quote-1')), before, 'server row untouched');
  assert.equal(server.inserts, 1);
});

test('quote replay is not acknowledged when the existing row is not visible to this owner or client', async () => {
  const server = fakeServer();
  await seedClient(server);
  server.tables.quotes.set('quote-1', { id: 'quote-1', client_id: 'client-1', user_id: 'other-owner', quote_number: 7, quote_data: {} });
  await assert.rejects(db.createQuote('client-1', quote(), OWNER), isOriginalDuplicate);
  server.tables.quotes.set('quote-1', { id: 'quote-1', client_id: 'client-2', user_id: OWNER, quote_number: 7, quote_data: {} });
  await assert.rejects(db.createQuote('client-1', quote(), OWNER), isOriginalDuplicate);
});

test('key order, undefined members and server-managed fields do not cause a false mismatch', () => {
  assert.equal(db.sameCreatedPayload(
    { b: 1, a: { y: [1, { q: 2, p: undefined }], x: 'v' }, quoteNumber: undefined, notes: undefined },
    { a: { x: 'v', y: [1, { q: 2 }] }, b: 1, quoteNumber: '41', created_at: 'now', updated_at: 'now', user_id: 'u' },
  ), true);
  assert.equal(db.sameCreatedPayload({ a: 1 }, { a: 2 }), false);
  assert.equal(db.sameCreatedPayload({ a: [1, 2] }, { a: [2, 1] }), false, 'array order is content');
  assert.equal(db.sameCreatedPayload({ a: 1 }, { a: 1, extra: 'x' }), false);
  assert.equal(db.sameCreatedPayload({ a: '1' }, { a: 1 }), false);
});

test('quote replay after a jsonb round trip (reordered keys, dropped undefined) is still acknowledged', async () => {
  const server = fakeServer();
  await seedClient(server);
  await db.createQuote('client-1', quote(), OWNER);
  const row = server.tables.quotes.get('quote-1');
  const reversed = obj => Array.isArray(obj) ? obj.map(reversed) : obj && typeof obj === 'object'
    ? Object.fromEntries(Object.entries(obj).reverse().map(([k, v]) => [k, reversed(v)])) : obj;
  row.quote_data = reversed(row.quote_data);
  assert.deepEqual(await db.createQuote('client-1', quote({ subject: undefined }), OWNER), { id: 'quote-1', quote_number: 41 });
});

test('commit-then-timeout client replay with identical payload is acknowledged without a second insert', async () => {
  const server = fakeServer();
  server.loseNextResponse = true;
  await assert.rejects(db.createClient(clientInfo(), OWNER), error => classifyRemoteError(error).kind === 'transient');
  const acked = await db.createClient(clientInfo(), OWNER);
  assert.equal(acked.id, 'client-1');
  assert.equal(server.inserts, 1);
});

test('client replay tolerates omitted optional fields stored as column defaults', async () => {
  const server = fakeServer();
  const sparse = clientInfo({ email: undefined, phone: undefined, pdfLanguage: undefined });
  await db.createClient(sparse, OWNER);
  // The database stores NOT NULL DEFAULT '' columns as '' when omitted.
  Object.assign(server.tables.clients.get('client-1'), { email: '', phone: '' });
  assert.equal((await db.createClient(sparse, OWNER)).id, 'client-1');
});

test('client replay with differing server content is a blocking conflict', async () => {
  const server = fakeServer();
  await db.createClient(clientInfo({ name: 'Bianchi' }), OWNER);
  await assert.rejects(db.createClient(clientInfo(), OWNER), assertBlockingConflict);
  assert.equal(server.tables.clients.get('client-1').name, 'Bianchi');
});

test('client replay is not acknowledged when the existing row belongs to another owner', async () => {
  const server = fakeServer();
  server.tables.clients.set('client-1', { ...clientInfo(), user_id: 'other-owner' });
  await assert.rejects(db.createClient(clientInfo(), OWNER), isOriginalDuplicate);
});
