// #27 residual (with #29/#30): a readable quote may carry fields this build
// does not know (written by a newer build with the same schema version).
// Reading, editing and writing it back must not drop them. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { quoteRevision } from '../src/domain/quoteRevision.ts';

const stubPlugin = {
  name: 'stub-data-api',
  setup(b) {
    b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
      contents: `
        export const dataApi = { from: (...args) => globalThis.__fakeDataApi(...args) };
        export const neonAuth = { getSession: async () => ({ data: null }) };
      `,
      loader: 'js',
    }));
  },
};
async function load(entry) {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', plugins: [stubPlugin] });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}
const db = await load('src/services/db.ts');
const archive = await load('src/services/archiveSnapshot.ts');
const records = await load('src/services/contracts/records.ts');

const OWNER = 'synthetic-owner';
const storedQuote = {
  schemaVersion: 1, id: 'q-ext', date: '01/01/2026', createdAt: '2026-01-01T00:00:00.000Z', type: 'INTERNI',
  discount: 0, totalCost: 50, customModules: [], subject: 'Sintetico',
  rooms: [{ id: 'r1', name: 'Stanza', futureRoomFlag: true, referencePhotos: [{ id: 'p1', name: 'a.jpg', futureCaption: 'nota' }] }],
  futureExtension: { a: [1, { b: null }] },
};

// Records every write; reads return the synthetic rows above.
function fakeApi() {
  const writes = [];
  globalThis.__fakeDataApi = table => {
    const result = (data) => {
      const chain = {
        eq: () => chain, match: () => chain, order: async () => ({ data }),
        select: () => chain, single: async () => ({ data: Array.isArray(data) ? data[0] : data }),
        maybeSingle: async () => ({ data: Array.isArray(data) ? data[0] : data }),
      };
      return chain;
    };
    return {
      select: () => result(table === 'clients'
        ? [{ id: 'c1', name: 'Cliente sintetico', created_at: '2026-01-01T00:00:00Z' }]
        : [{ id: 'q-ext', client_id: 'c1', quote_number: 3, created_at: '2026-01-01T00:00:00Z', quote_data: structuredClone(storedQuote) }]),
      insert: payload => { writes.push(['insert', table, payload]); return result({ id: payload.id, quote_number: 4, ...payload }); },
      update: payload => { writes.push(['update', table, payload]); return result({ id: 'q-ext', quote_number: 3, ...payload }); },
    };
  };
  return writes;
}

test('read → edit → updateQuote keeps unknown top-level, room and photo fields (#27)', async () => {
  const writes = fakeApi();
  const [client] = await db.getClientsWithQuotes(OWNER);
  const [quote] = client.quotes;
  assert.deepEqual(quote.futureExtension, storedQuote.futureExtension);
  assert.equal(quote.quoteNumber, '3', 'the server number still wins over the payload');
  // An edit made by this build: spread of the in-memory copy, as the editor does.
  const edited = { ...quote, subject: 'Modificato', rooms: quote.rooms.map(room => ({ ...room, referencePhotos: room.referencePhotos.map(p => ({ ...p, dataUrl: 'data:image/png;base64,AAAA' })) })) };
  await db.updateQuote(edited, OWNER);
  const [[kind, table, payload]] = writes;
  assert.deepEqual([kind, table], ['update', 'quotes']);
  const written = payload.quote_data;
  assert.deepEqual(written.futureExtension, storedQuote.futureExtension, 'unknown top-level field written back');
  assert.equal(written.rooms[0].futureRoomFlag, true, 'unknown room field written back');
  assert.deepEqual(written.rooms[0].referencePhotos, [{ id: 'p1', name: 'a.jpg', futureCaption: 'nota' }], 'unknown photo field kept, bytes stay on the device');
  assert.equal(written.schemaVersion, 1);
  assert.equal(written.subject, 'Modificato');
});

test('the paged archive mapper keeps unknown fields too, and they never cause a false revision conflict', async () => {
  const mapped = archive.mapArchiveRows([{ id: 'c1', name: 'Cliente sintetico', created_at: '2026-01-01T00:00:00Z' }],
    [{ id: 'q-ext', client_id: 'c1', quote_number: 3, created_at: '2026-01-01T00:00:00Z', quote_data: structuredClone(storedQuote) }]);
  const quote = mapped.clients[0].quotes[0];
  assert.deepEqual(quote.futureExtension, storedQuote.futureExtension);
  assert.equal('schemaVersion' in quote, false);
  // The revision covers the fields this build edits: the server copy (with
  // extensions) and the in-memory copy agree.
  assert.equal(quoteRevision(storedQuote), quoteRevision(quote));
});

test('a create replayed with unknown fields inserts them unchanged', async () => {
  const writes = fakeApi();
  const { schemaVersion: _v, ...inMemory } = storedQuote;
  await db.createQuote('c1', inMemory, OWNER);
  const insert = writes.find(([kind]) => kind === 'insert');
  assert.deepEqual(insert[2].quote_data.futureExtension, storedQuote.futureExtension);
  assert.equal(insert[2].quote_data.rooms[0].futureRoomFlag, true);
});

test('#59: the stored schemaVersion is computed per document (2 only with the new pricing features)', async () => {
  const writes = fakeApi();
  const [client] = await db.getClientsWithQuotes(OWNER);
  const [quote] = client.quotes;
  await db.updateQuote({ ...quote, pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 } } }, OWNER);
  await db.updateQuote({ ...quote, type: 'GENERICA', workItems: [{ id: 'w', name: 'Opzione', price: 1, billing: 'fixed', optional: true }] }, OWNER);
  await db.updateQuote({ ...quote, subject: 'Solo testo' }, OWNER);
  assert.deepEqual(writes.map(([, , payload]) => payload.quote_data.schemaVersion), [2, 2, 1]);
  assert.deepEqual(writes[0][2].quote_data.pricing, { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 } });
});

test('ADR 0012 §6: a v2 document switched back to v1 features is still stored as v2 (no MY426)', async () => {
  const writes = fakeApi();
  const [client] = await db.getClientsWithQuotes(OWNER);
  const [quote] = client.quotes;
  // As read back from the server after a v2 write: the stored version is carried in memory.
  const mapped = records.mapClientRows([{ id: 'c1' }], [{ id: quote.id, client_id: 'c1', quote_number: 3, quote_data: { ...quote, schemaVersion: 2 } }]).clients[0].quotes[0];
  assert.equal(mapped.schemaVersion, 2);
  await db.updateQuote({ ...mapped, pricing: undefined, subject: 'Senza prezzi nuovi' }, OWNER);
  assert.equal(writes.at(-1)[2].quote_data.schemaVersion, 2, 'never lowered by a normal edit');
});
