import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// #110: the archive read pages through the synthetic Data API and only
// returns a snapshot that satisfies the completeness contract.
const compiled = await build({
  entryPoints: ['src/services/archiveSnapshot.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...args) => globalThis.__fakeDataApi(...args) };\nexport const neonAuth = {};',
        loader: 'js',
      }));
    },
  }],
});
const archive = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

function fakeDataApi(tables, log, { failRequest } = {}) {
  return table => {
    const query = { table, filters: [], orders: [] };
    const builder = {
      select(columns, options) { query.columns = columns; query.count = options?.count; return builder; },
      eq(column, value) { query.filters.push([column, value]); return builder; },
      order(column, options) { query.orders.push([column, options.ascending]); return builder; },
      range(from, to) {
        log.push([table, from, to]);
        if (failRequest?.(table, from)) return Promise.resolve({ data: null, error: { message: 'synthetic interruption' }, count: null });
        const rows = tables[table];
        assert.equal(query.count, 'exact');
        assert.deepEqual(query.filters, [['user_id', 'synthetic-owner']]);
        assert.deepEqual(query.orders, [['created_at', false], ['id', false]]);
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null, count: rows.length });
      },
    };
    return builder;
  };
}

const clients = Array.from({ length: 101 }, (_, i) => ({ id: `c${i}`, name: `Cliente ${i}`, created_at: '2025-01-01T00:00:00Z' }));
const quotes = Array.from({ length: 60 }, (_, i) => ({
  id: `q${i}`, client_id: `c${i % 3}`, quote_number: i + 1, created_at: '2025-01-01T00:00:00Z',
  quote_data: { id: `q${i}`, rooms: [], discount: 0, totalCost: 10, schemaVersion: 1 },
}));

test('reads every page of 50 and returns a verified complete archive', async () => {
  const log = [];
  globalThis.__fakeDataApi = fakeDataApi({ clients, quotes }, log);
  const result = await archive.fetchCompleteArchive('synthetic-owner');
  assert.equal(result.complete, true);
  assert.deepEqual(result.counts, { clients: 101, quotes: 60 });
  assert.equal(result.clients.length, 101);
  assert.equal(result.clients[0].quotes.length, 20);
  assert.ok(archive.isCompleteArchive(result));
  // #58 C2: the two lists are read at the same time, each page after page to its proven end.
  assert.deepEqual(log.filter(([table]) => table === 'clients'), [['clients', 0, 49], ['clients', 50, 99], ['clients', 100, 149]]);
  assert.deepEqual(log.filter(([table]) => table === 'quotes'), [['quotes', 0, 49], ['quotes', 50, 99]]);
  assert.equal(log.length, 5);
});

test('an interrupted second page is a missing page, not an absence', async () => {
  const log = [];
  globalThis.__fakeDataApi = fakeDataApi({ clients, quotes }, log, { failRequest: (table, from) => table === 'clients' && from === 50 });
  await assert.rejects(archive.fetchCompleteArchive('synthetic-owner'), error => error.message === 'synthetic interruption');
  // The quotes list runs alongside (#58 C2) and is discarded; the customers stop at the missing page.
  assert.deepEqual(log.filter(([table]) => table === 'clients'), [['clients', 0, 49], ['clients', 50, 99]], 'no later page after a missing page');
});

test('a partial structure is never accepted as complete', () => {
  assert.equal(archive.isCompleteArchive({ clients: [] }), false);
  assert.equal(archive.isCompleteArchive({ complete: true, clients: [{ info: { id: 'a' } }], counts: { clients: 2, quotes: 0 } }), false);
  assert.equal(archive.isCompleteArchive({ complete: true, clients: [{ info: { id: 'a' } }, { info: { id: 'a' } }], counts: { clients: 2, quotes: 0 } }), false);
});

test('the client language survives the archive read mapping (#33)', async () => {
  globalThis.__fakeDataApi = fakeDataApi({ clients: [{ id: 'en', name: 'A', created_at: '2025-01-01T00:00:00Z', pdf_language: 'en' }, { id: 'none', name: 'B', created_at: '2025-01-01T00:00:00Z' }], quotes: [] }, []);
  const result = await archive.fetchCompleteArchive('synthetic-owner');
  assert.deepEqual(result.clients.map(c => c.info.pdfLanguage), ['en', 'it']);
});
