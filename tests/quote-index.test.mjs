// #58a: archive index. Lists read the 0010 index columns (never quote_data), documents are read
// only when needed, a list-only shell is never saved, offline search works on the device copy.
// Synthetic data only (tests/fixtures/synthetic-archive.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { syntheticArchive, syntheticQuote } from './fixtures/synthetic-archive.mjs';

const here = dirname(fileURLToPath(import.meta.url));
Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
const tails = new Map();
const fakeLocks = {
  request(name, options, callback) {
    const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
    tails.set(name, task.catch(() => {}));
    return task;
  },
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, locks: fakeLocks }, configurable: true });

const output = await build({
  stdin: {
    contents: [
      "export * as archive from '../src/services/archiveSnapshot.ts';",
      "export * as offline from '../src/services/offline.ts';",
      "export * as index from '../src/domain/quoteIndex.ts';",
      "export * as db from '../src/services/db.ts';",
    ].join('\n'),
    resolveDir: here, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{
    name: 'stub-neon',
    setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const dataApi = { from: (...a) => globalThis.__fakeDataApi(...a), rpc: async () => ({ data: null, error: { code: "PGRST202", message: "no rpc" } }) };\nexport const neonAuth = {};',
        loader: 'js',
      }));
    },
  }],
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
const { archive, offline, index, db } = mod;

const INDEX_COLUMNS = ['subject', 'quote_date', 'doc_created_at', 'quote_type', 'schema_version', 'gross_cents', 'net_cents'];

/**
 * PostgREST-like stand-in. With `migrated0010`, quote rows get the derived columns computed like the
 * trigger (indexFieldsOf, checked against SQL in database/tests/0010_quote_index.sql); without it any
 * reference to them fails with 42703. Records every request and the bytes of every response.
 */
function server(seed, { migrated0010 = true } = {}) {
  const tables = { clients: seed.clients.map(r => ({ ...r })), quotes: seed.quotes.map(r => ({ ...r })) };
  const derive = row => {
    const f = index.indexFieldsOf(row.quote_data);
    Object.assign(row, { subject: f.subject ?? null, quote_date: f.quoteDate ?? null, doc_created_at: f.docCreatedAt ?? null,
      quote_type: f.type ?? null, schema_version: f.schemaVersion, gross_cents: f.grossCents, net_cents: f.netCents });
  };
  if (migrated0010) tables.quotes.forEach(derive);
  const log = [];
  const api = table => {
    const q = { table, filters: [], columns: '*', count: null, limit: null };
    const run = (from, to) => {
      const cols = q.columns.split(',').map(c => c.trim());
      if (!migrated0010 && cols.some(c => INDEX_COLUMNS.includes(c) || c === 'updated_at')) {
        log.push({ table, cols, error: true });
        return { data: null, error: { code: '42703', message: 'column does not exist' }, count: null };
      }
      let rows = (tables[table] ?? []).filter(row => q.filters.every(([op, col, val]) =>
        op === 'eq' ? row[col] === val : op === 'is' ? (row[col] ?? null) === val : op === 'in' ? val.includes(row[col]) : true));
      const total = rows.length;
      if (from !== undefined) rows = rows.slice(from, to + 1);
      if (q.limit !== null) rows = rows.slice(0, q.limit);
      const data = rows.map(row => Object.fromEntries(cols.map(c => [c, row[c] ?? null])));
      log.push({ table, cols, from, to, rows: data.length, bytes: JSON.stringify(data).length, filters: q.filters.map(f => f.slice(0, 2).join(':')) });
      return { data, error: null, count: q.count === 'exact' ? total : null };
    };
    const builder = {
      select(columns, options) { q.columns = columns; q.count = options?.count ?? null; return builder; },
      eq(col, val) { q.filters.push(['eq', col, val]); return builder; },
      is(col, val) { q.filters.push(['is', col, val]); return builder; },
      in(col, val) { q.filters.push(['in', col, val]); return builder; },
      order() { return builder; },
      limit(n) { q.limit = n; return builder; },
      range(from, to) { return Promise.resolve(run(from, to)); },
      then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
    };
    return builder;
  };
  return { api, log, tables, derive };
}

const USER = 'synthetic-owner';
const emptyLocal = () => ({ docs: new Map(), index: new Map(), checkpointAt: null });

test('index fields: same values as the SQL trigger cases of 0010', () => {
  const cases = [
    [{ type: 'INTERNI', date: '03/02/2025', subject: 'Tinteggiatura soggiorno', totalCost: 1234.56, rooms: [] }, { subject: 'Tinteggiatura soggiorno', quoteDate: '03/02/2025', type: 'INTERNI', grossCents: 123456, netCents: 123456, schemaVersion: 1 }],
    [{ type: 'ESTERNI', totalCost: 0.145, createdAt: '2026-01-02T10:00:00.000Z' }, { grossCents: 15, docCreatedAt: '2026-01-02T10:00:00.000Z' }],
    [{ schemaVersion: 2, type: 'GENERICA', totalCost: 1220, pricing: { vat: { mode: 'rate', ratePct: 22 } } }, { grossCents: 122000, netCents: null, schemaVersion: 2 }],
    [{ schemaVersion: 2, totalCost: 500.1, pricing: { vat: { mode: 'esclusa' } } }, { grossCents: 50010, netCents: 50010 }],
    [{ schemaVersion: 2, totalCost: '99', subject: 42, pricing: { vat: { mode: 'forfettario' } } }, { grossCents: 0, netCents: 0, subject: undefined }],
    [{}, { grossCents: 0, type: undefined, schemaVersion: 1 }],
  ];
  for (const [doc, expected] of cases) {
    const f = index.indexFieldsOf(doc);
    for (const [key, value] of Object.entries(expected)) assert.equal(f[key], value, `${key} of ${JSON.stringify(doc)}`);
  }
});

test('1 000 customers / 10 000 quotes, cold device: the list payload has no quote_data and documents are bounded', async () => {
  const seed = syntheticArchive();
  const fake = server(seed);
  globalThis.__fakeDataApi = fake.api;
  archive.resetQuoteIndexProbe(); db.resetServerFeatures();
  const started = performance.now();
  assert.equal(await archive.quoteIndexAvailable(USER), true);
  const result = await archive.fetchCompleteArchive(USER, undefined, emptyLocal());
  const elapsed = performance.now() - started;
  assert.ok(archive.isCompleteArchive(result) && archive.isIndexedArchive(result));
  assert.deepEqual(result.counts, { clients: 1000, quotes: 10000 });
  const listReads = fake.log.filter(r => r.table === 'quotes' && r.from !== undefined);
  assert.ok(listReads.length >= 20, 'paged index read');
  for (const read of listReads) assert.ok(!read.cols.includes('quote_data'), 'no quote_data in a list page');
  const detailReads = fake.log.filter(r => r.table === 'quotes' && r.cols.includes('quote_data'));
  const documents = detailReads.reduce((n, r) => n + r.rows, 0);
  assert.equal(documents, index.INDEX_SYNC_LIMITS.recent, 'only the most recent documents are read');
  const shells = index.countShells(result.clients);
  assert.equal(shells, 10000 - index.INDEX_SYNC_LIMITS.recent);
  const listBytes = listReads.reduce((n, r) => n + r.bytes, 0);
  const fullBytes = JSON.stringify(seed.quotes.map(q => q.quote_data)).length;
  assert.ok(listBytes < fullBytes / 2, `index ${listBytes} B vs documents ${fullBytes} B`);
  // Shells carry what the lists show: number, subject, total, type, date.
  const sample = result.clients.flatMap(c => c.quotes).find(index.isQuoteShell);
  const source = seed.quotes.find(q => q.id === sample.id);
  assert.equal(sample.quoteNumber, String(source.quote_number));
  assert.equal(sample.subject, source.quote_data.subject);
  assert.equal(sample.totalCost, source.quote_data.totalCost);
  assert.equal(sample.date, source.quote_data.date);
  assert.equal(sample.type, source.quote_data.type);
  assert.deepEqual(sample.rooms, []);
  console.log(`# perf: index ${listBytes} B in ${listReads.length} pages, ${documents} documents, vs ${fullBytes} B of documents; mapped in ${elapsed.toFixed(0)} ms`);
});

test('warm device: current documents are kept, only changed ones are read', async () => {
  const seed = syntheticArchive({ clients: 50, quotes: 400 });
  const fake = server(seed);
  globalThis.__fakeDataApi = fake.api;
  archive.resetQuoteIndexProbe();
  const first = await archive.fetchCompleteArchive(USER, undefined, emptyLocal());
  const docs = new Map(first.clients.flatMap(c => c.quotes).filter(q => !index.isQuoteShell(q)).map(q => [q.id, q]));
  const localIndex = new Map(first.index.map(e => [e.id, e]));
  // Two documents change on another device.
  const changed = fake.tables.quotes.filter(q => docs.has(q.id)).slice(0, 2);
  for (const row of changed) { row.quote_data = { ...row.quote_data, subject: 'Cambiato altrove' }; row.revision = 2; fake.derive(row); }
  fake.log.length = 0;
  const second = await archive.fetchCompleteArchive(USER, undefined, { docs, index: localIndex, checkpointAt: Date.now() });
  const read = fake.log.filter(r => r.cols.includes('quote_data')).reduce((n, r) => n + r.rows, 0);
  assert.equal(read, 2);
  assert.equal(second.kept.size, docs.size - 2);
  const updated = second.clients.flatMap(c => c.quotes).find(q => q.id === changed[0].id);
  assert.equal(updated.subject, 'Cambiato altrove');
  assert.equal(second.index.find(e => e.id === changed[0].id).revision, 2);
});

test('plan: stale local copies are read, copies older than the last full refresh are kept, newer schema always read', () => {
  const entry = (id, updatedAt, extra = {}) => ({ id, clientId: 'c', updatedAt, revision: 3, schemaVersion: 1, grossCents: 0, netCents: 0, detail: false, ...extra });
  const docs = new Map([['a', {}], ['b', {}], ['c', {}]]);
  const now = Date.parse('2026-12-01T12:00:00Z');
  const plan = index.planIndexSync([
    entry('a', '2026-11-01T00:00:00Z'),            // no local index entry, unchanged since the checkpoint: keep
    entry('b', '2026-12-01T11:59:00Z'),            // changed after the checkpoint: read
    entry('c', '2026-11-01T00:00:00Z'),            // known at another revision: read
    entry('d', '2026-01-01T00:00:00Z', { schemaVersion: 9 }), // future document: read
    entry('e', '2025-01-01T00:00:00Z'),            // old, not on the device, outside the window: shell
  ], { docs, index: new Map([['c', { revision: 2, detail: true }]]), checkpointAt: now }, 2, { recent: 2, maxFetch: 10, skewMs: 60_000 });
  assert.deepEqual([...plan.keep], ['a']);
  assert.deepEqual(plan.fetch.sort(), ['b', 'c', 'd']);
  assert.deepEqual([...plan.shell], ['e']);
});

test('without migration 0010 the full archive is read as before', async () => {
  const seed = syntheticArchive({ clients: 5, quotes: 20 });
  const fake = server(seed, { migrated0010: false });
  globalThis.__fakeDataApi = fake.api;
  archive.resetQuoteIndexProbe();
  assert.equal(await archive.quoteIndexAvailable(USER), false);
  const result = await archive.fetchCompleteArchive(USER, undefined, emptyLocal());
  assert.equal(archive.isIndexedArchive(result), false);
  assert.equal(index.countShells(result.clients), 0);
  assert.equal(result.clients.flatMap(c => c.quotes).length, 20);
});

test('a shell is never saved: device store, server write, and the device copy survives a refresh', async () => {
  const seed = syntheticArchive({ clients: 3, quotes: 30 });
  const fake = server(seed);
  globalThis.__fakeDataApi = fake.api;
  archive.resetQuoteIndexProbe();
  const user = 'shell-user';
  await offline.setUserScope(user);
  await offline.initDB(user);
  const token = await offline.getSnapshotToken(user);
  const result = await archive.fetchIndexedArchive(USER, emptyLocal());
  // Persist like useClientData does: shells must not reach the `quotes` store.
  assert.equal(await offline.replaceClientsAndQuotes(result, user, () => true, token), true);
  const stored = await offline.getAllClientsWithQuotes(user);
  const storedQuotes = stored.flatMap(c => c.quotes);
  assert.equal(storedQuotes.some(index.isQuoteShell), false);
  assert.equal(storedQuotes.length, 30 - index.countShells(result.clients));
  const localIndex = await archive.readLocalQuoteIndex(user);
  assert.equal(localIndex.length, 30);
  // Local view = documents + shells of the index (offline start).
  const view = index.withIndexShells(stored, localIndex, 2);
  assert.equal(view.flatMap(c => c.quotes).length, 30);

  const shell = result.clients.flatMap(c => c.quotes).find(index.isQuoteShell) ?? index.shellFromEntry(result.index[0]);
  const owner = result.clients.find(c => c.quotes.some(q => q.id === shell.id)).info.id;
  await assert.rejects(offline.stageQuote(owner, { ...shell, subject: 'Modificato' }, user), /QUOTE_SHELL_WRITE/);
  await assert.rejects(db.updateQuote({ ...shell }, USER), err => err?.code === index.QUOTE_SHELL_WRITE);
  await assert.rejects(db.createQuote(owner, structuredClone(shell), USER), err => err?.code === index.QUOTE_SHELL_WRITE);
  assert.equal(JSON.parse(JSON.stringify(shell))[index.QUOTE_SHELL], true, 'the marker survives serialisation');
  assert.equal(structuredClone(shell)[index.QUOTE_SHELL], true, 'the marker survives structured clone (IndexedDB)');
});

test('opening a shell reads and stores its document; a deleted document does not come back as a shell', async () => {
  const seed = syntheticArchive({ clients: 2, quotes: 6 });
  const fake = server(seed);
  globalThis.__fakeDataApi = fake.api;
  archive.resetQuoteIndexProbe();
  const user = 'open-user';
  await offline.setUserScope(user);
  await offline.initDB(user);
  const all = await archive.fetchIndexedArchive(USER, emptyLocal());
  // Make every quote a shell on the device, as after a cold start beyond the recent window.
  const shellsOnly = { ...all, clients: all.clients.map(c => ({ ...c, quotes: c.quotes.map(q => index.shellFromEntry(all.index.find(e => e.id === q.id))) })),
    index: all.index.map(e => ({ ...e, detail: false })), kept: new Set() };
  assert.equal(await offline.replaceClientsAndQuotes(shellsOnly, user, () => true, await offline.getSnapshotToken(user)), true);
  assert.equal((await offline.getAllClientsWithQuotes(user)).flatMap(c => c.quotes).length, 0);
  const target = all.index[0];
  const detail = await archive.readQuoteDetail(USER, target.id);
  assert.ok(detail.quote && !index.isQuoteShell(detail.quote));
  assert.equal(await archive.cacheQuoteDetail(user, detail), true);
  assert.equal(await archive.cacheQuoteDetail(user, detail), false, 'a stored copy always wins');
  let view = index.withIndexShells(await offline.getAllClientsWithQuotes(user), await archive.readLocalQuoteIndex(user), 2);
  const opened = view.flatMap(c => c.quotes).find(q => q.id === target.id);
  assert.equal(index.isQuoteShell(opened), false);
  assert.deepEqual(opened.rooms, seed.quotes.find(q => q.id === target.id).quote_data.rooms);
  // Deleted on this device: the document goes, the index entry (detail: true) does not resurrect it.
  await offline.deleteQuote(target.id, user);
  view = index.withIndexShells(await offline.getAllClientsWithQuotes(user), await archive.readLocalQuoteIndex(user), 2);
  assert.equal(view.flatMap(c => c.quotes).some(q => q.id === target.id), false);
  assert.equal(view.flatMap(c => c.quotes).length, 5);
  // Gone from the server: null, the screen says so.
  assert.equal(await archive.readQuoteDetail(USER, 'missing-id'), null);
});

test('offline search over the device copy: customer, address, phone, number, subject; says "solo dal dispositivo"', () => {
  const seed = syntheticArchive({ clients: 20, quotes: 60 });
  const entries = seed.quotes.map(row => ({ ...index.entryFromRow({ ...row, ...(() => { const f = index.indexFieldsOf(row.quote_data); return { subject: f.subject, quote_date: f.quoteDate, quote_type: f.type, gross_cents: f.grossCents, schema_version: f.schemaVersion }; })() }) }));
  const clients = seed.clients.map(c => ({ info: { id: c.id, name: c.name, address: c.address, city: c.city, zip: c.zip, province: c.province, taxId: '', email: c.email, phone: c.phone, createdAt: c.created_at }, quotes: [] }));
  const view = index.withIndexShells(clients, entries, 2);
  const offlineResult = index.searchLocalArchive(view, 'Via Prova 7', false);
  assert.equal(offlineResult.deviceOnly, true);
  assert.equal(offlineResult.notice, index.DEVICE_ONLY_RESULTS);
  assert.ok(offlineResult.results.some(r => r.client.info.id === 'sc7'));
  assert.ok(index.searchLocalArchive(view, '000 1000013', false).results.some(r => r.client.info.id === 'sc13'));
  const bySubject = index.searchLocalArchive(view, 'appartamento 42', true);
  assert.equal(bySubject.deviceOnly, false);
  assert.equal(bySubject.notice, null);
  assert.ok(bySubject.results.some(r => r.quote?.id === 'sq42'));
  const number = seed.quotes.find(q => q.id === 'sq5').quote_number;
  assert.ok(index.searchLocalArchive(view, String(number), false).results.some(r => r.quote?.id === 'sq5'));
  assert.deepEqual(index.searchLocalArchive(view, '   ', false).results, []);
  // A document of the synthetic generator is a few KB, like a real one.
  assert.ok(JSON.stringify(syntheticQuote('x', 3)).length > 1000);
});
