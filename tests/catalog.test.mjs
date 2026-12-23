// «I miei prezzi» (#53): domain rules, CSV import of an Italian Excel file, and the offline queue
// with its Data API adapter. Synthetic data only, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import {
  buildItem, draftFromRow, exportCatalogCsv, findExisting, importTemplateCsv, isUsed, previewImport, priceLabel, searchCatalog, toExtraItem, toWorkItem,
} from '../src/domain/catalog.ts';
import { decodeCsv } from '../src/domain/csv.ts';
import { totals } from '../src/domain/quote.ts';

const item = (name, extra = {}) => buildItem({ name, category: 'tinteggiatura', unit: 'm2', priceCents: 700, ...extra }, { id: name });

test('a price change never alters quotes already made: rows are copies', () => {
  const entry = item('Lavabile');
  const row = toWorkItem(entry, 'r1', 10);
  const extra = toExtraItem(entry, 'e1');
  const quote = { id: 'q', date: '1/12/2026', type: 'GENERICA', rooms: [], discount: 0, totalCost: 70, workItems: [row] };
  const before = JSON.stringify(quote);
  const dearer = buildItem({ name: 'Lavabile nuova', category: 'altro', unit: 'h', priceCents: 9900 }, { previous: entry });
  Object.assign(entry, dearer);
  assert.equal(JSON.stringify(quote), before);
  assert.equal(totals(quote).totalCost, 70);
  assert.deepEqual(extra, { id: 'e1', name: 'Lavabile', kind: 'custom', price: 7, type: 'per_sqm', appliedSurface: 'all' });
  assert.equal(dearer.id, 'Lavabile', 'same entry');
});

test('search ignores accents, case and apostrophes; most used first; inactive hidden', () => {
  const items = [item('Velatura dell’androne'), item('Smalto', { notes: 'per ringhiere' }), { ...item('Idropittura traspirante'), usedCount: 3 },
    item('Idropittura lavabile'), { ...item('Idropittura vecchia'), active: false }, item('Pulizia però accurata')];
  assert.deepEqual(searchCatalog(items, 'IDRO').map(i => i.name), ['Idropittura traspirante', 'Idropittura lavabile']);
  assert.deepEqual(searchCatalog(items, "dell'and").map(i => i.name), ['Velatura dell’androne']);
  assert.deepEqual(searchCatalog(items, 'pero').map(i => i.name), ['Pulizia però accurata']);
  assert.deepEqual(searchCatalog(items, 'ringhiere smalto').map(i => i.name), ['Smalto']);
  assert.equal(searchCatalog(items, '').length, 5);
  assert.equal(searchCatalog(items, '')[0].name, 'Idropittura traspirante');
  assert.equal(searchCatalog(items, 'idro', { includeInactive: true }).length, 3);
  assert.equal(searchCatalog(items, '', { limit: 2 }).length, 2);
});

test('save from a row, existing entry, used entries and price labels', () => {
  const draft = draftFromRow({ name: ' Stucco ', price: 12.3, billing: 'per_m', qty: 9 });
  assert.deepEqual(draft, { name: 'Stucco', category: 'altro', unit: 'm', priceCents: 1230 });
  assert.ok(findExisting([buildItem(draft)], 'STUCCO', 'm'));
  assert.equal(findExisting([buildItem(draft)], 'Stucco', 'h'), undefined);
  assert.equal(isUsed(item('a')), false);
  assert.equal(isUsed({ ...item('a'), usedCount: 1 }), true);
  assert.equal(priceLabel(700, 'm2').replace(/\s/g, ' '), '€ 7,00/m²');
  assert.equal(priceLabel(125000, 'corpo'), '€ 1.250,00 a corpo');
});

/** Windows-1252 bytes, as «CSV (delimitato dal separatore di elenco)» saves them. */
const windows1252 = text => Uint8Array.from([...text].map(char => char === '€' ? 0x80 : char === '’' ? 0x92 : char.charCodeAt(0)));

test('import of an Italian Excel price list: 180 rows with accents, quotes and empty fields', () => {
  const units = ['m²', 'mq', 'ml', 'ora', 'cad.', 'a corpo'];
  const lines = ['Nome;Unità;Prezzo;Categoria;Costo;Note'];
  for (let i = 1; i <= 180; i++) {
    const name = i % 3 === 0 ? `"Tinta ""Perla"" n. ${i}; due mani"` : i % 3 === 1 ? `Rasatura già pronta ${i}` : `Velatura dell’androne ${i}`;
    const price = i === 7 ? '"€ 1.234,50"' : `${i},50`;
    lines.push([name, units[i % units.length], price, i % 2 ? 'Preparazione e protezioni' : '', i % 4 ? '' : '3,20', i % 5 ? '' : '"prima riga\r\nseconda"'].join(';'));
  }
  const preview = previewImport(decodeCsv(windows1252(lines.join('\r\n') + '\r\n\r\n;;;;;\r\n')));
  assert.equal(preview.fileError, undefined);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.rows.length, 180);
  const byName = new Map(preview.rows.map(row => [row.draft.name, row.draft]));
  assert.deepEqual(byName.get('Tinta "Perla" n. 3; due mani'), { name: 'Tinta "Perla" n. 3; due mani', unit: 'h', category: 'preparazione', priceCents: 350 });
  assert.equal(byName.get('Velatura dell’androne 2').unit, 'm');
  assert.equal(byName.get('Rasatura già pronta 7').priceCents, 123450);
  assert.equal(byName.get('Velatura dell’androne 20').costCents, 320);
  assert.equal(byName.get('Velatura dell’androne 5').notes, 'prima riga\r\nseconda');
});

test('import reports each bad row with its line and never guesses', () => {
  const file = ['Descrizione;UM;Prezzo unitario', 'Buona;mq;7,50', ';mq;1', 'Senza unità;;1', 'Strana;kg;1', 'Gratis?;h;', 'Negativo;h;-2', 'BUONA;m2;9', 'Vecchia;h;1'].join('\n');
  const preview = previewImport(file, [item('Vecchia', { unit: 'h' })]);
  assert.deepEqual(preview.rows.map(row => row.draft.name), ['Buona']);
  assert.deepEqual(preview.errors.map(error => error.line), [3, 4, 5, 6, 7, 8, 9]);
  assert.match(preview.errors[2].message, /kg/);
  assert.match(preview.errors[5].message, /Già presente/);
  assert.match(previewImport('Nome;Prezzo\nx;1').fileError, /Unità/);
  assert.match(previewImport('  \n').fileError, /vuoto/);
  assert.match(previewImport(`Nome;Unità;Prezzo\n${'x;h;1\n'.repeat(2001)}`).fileError, /troppe righe/);
});

test('export is injection safe and imports back', () => {
  const items = [item('=SOMMA(A1)', { notes: '@x', costCents: 100 }), item('-20% promo', { priceCents: 1234567 })];
  const csv = exportCatalogCsv(items);
  assert.ok(csv.includes("'=SOMMA(A1)") && csv.includes("'@x") && csv.includes("'-20% promo") && csv.includes('12345,67'));
  const back = previewImport(csv);
  assert.deepEqual(back.rows.map(row => [row.draft.name, row.draft.priceCents, row.draft.notes]), [['=SOMMA(A1)', 700, '@x'], ['-20% promo', 1234567, undefined]]);
  assert.equal(previewImport(importTemplateCsv()).rows.length, 2);
});

// ---- offline queue + Data API adapter ---------------------------------------

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
const tails = new Map();
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { onLine: true, locks: { request(name, options, callback) {
    const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
    tails.set(name, task.catch(() => {}));
    return task;
  } } },
});

/** Two tables of the Data API; `server.fail` forces an answer. */
const server = { rows: { catalog_items: [], quote_templates: [] }, fail: null, canDelete: true, used: [] };
globalThis.__catalogApi = {
  from(table) {
    const query = { op: 'select', filters: [] };
    const run = () => {
      if (server.fail) return { data: null, error: server.fail, status: 404 };
      const rows = server.rows[table] ?? [];
      const match = rows.filter(row => query.filters.every(([column, value]) => row[column] === value));
      if (query.op === 'insert') {
        if (rows.some(row => row.id === query.value.id)) return { data: null, error: { code: '23505' }, status: 409 };
        rows.push({ active: true, ...query.value });
        return { data: null, error: null };
      }
      if (query.op === 'update') match.forEach(row => Object.assign(row, query.value));
      if (query.op === 'delete') {
        if (!server.canDelete) return { data: [], error: null };
        server.rows[table] = rows.filter(row => !match.includes(row));
      }
      return { data: match.map(row => ({ ...row })), error: null };
    };
    const builder = {
      select() { return builder; },
      insert(value) { query.op = 'insert'; query.value = value; return builder; },
      update(value) { query.op = 'update'; query.value = value; return builder; },
      delete() { query.op = 'delete'; return builder; },
      eq(column, value) { query.filters.push([column, value]); return builder; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return builder;
  },
  rpc(fn, args) { server.used.push(args.p_id); return Promise.resolve({ data: null, error: null }); },
};

const bundle = await build({
  stdin: {
    contents: "export * as offline from '../src/services/offline.ts';\nexport * as ops from '../src/services/outbox/catalogOps.ts';\n",
    resolveDir: dirname(fileURLToPath(import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: 'db', namespace: 'stub' }));
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'neon', namespace: 'stub' }));
      b.onLoad({ filter: /^db$/, namespace: 'stub' }, () => ({
        contents: ['createClient', 'updateClient', 'deleteClient', 'createQuote', 'updateQuote', 'deleteQuote', 'upsertCompanySettings', 'restoreClient', 'restoreQuote', 'purgeClient', 'purgeQuote']
          .map(name => `export const ${name} = async () => {};`).join('\n') + '\nexport const verifyReplaySession = async () => true;', loader: 'js',
      }));
      b.onLoad({ filter: /^neon$/, namespace: 'stub' }, () => ({ contents: 'export const dataApi = globalThis.__catalogApi; export const neonAuth = {};', loader: 'js' }));
    },
  }],
});
const { offline, ops } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('changes are kept on the device, queued, and replayed in order', async () => {
  const userId = 'u-catalog';
  await offline.setUserScope(userId);
  navigator.onLine = false;
  const entry = buildItem({ name: 'Lavabile', category: 'tinteggiatura', unit: 'm2', priceCents: 700 });
  await ops.stageCatalogItem(entry, userId, { isNew: true });
  const counted = await ops.markCatalogItemUsed(entry, userId);
  await ops.stageCatalogItem({ ...counted, priceCents: 800 }, userId, { isNew: false });
  assert.equal(await offline.pendingCount(userId), 3);

  navigator.onLine = true;
  assert.equal(await offline.processQueue(userId, { manual: true }), 'confirmed');
  assert.equal(await offline.pendingCount(userId), 0);
  assert.deepEqual(server.rows.catalog_items.map(r => [r.id, r.price_cents, r.user_id]), [[entry.id, 800, userId]]);
  assert.deepEqual(server.used, [entry.id]);

  // Loading keeps the device copy of rows with queued work and drops rows deleted elsewhere.
  navigator.onLine = false;
  await ops.stageCatalogItem({ ...counted, priceCents: 900 }, userId, { isNew: false });
  let loaded = await ops.loadCatalog(userId);
  assert.equal(loaded.state, 'ready');
  assert.equal(loaded.items[0].priceCents, 900);
  navigator.onLine = true;
  await offline.processQueue(userId, { manual: true });

  server.rows.catalog_items = [];
  // An edit of an entry deleted on another device does not bring it back.
  await ops.stageCatalogItem({ ...counted, priceCents: 1000 }, userId, { isNew: false });
  await offline.processQueue(userId, { manual: true });
  assert.deepEqual(server.rows.catalog_items, []);
  loaded = await ops.loadCatalog(userId);
  assert.deepEqual(loaded.items, []);
  await offline.setUserScope(undefined);
});

test('a delete the role does not allow is dropped with a notice (#55); a server without 0007 reports unavailable', async () => {
  const userId = 'u-member';
  await offline.setUserScope(userId);
  const entry = buildItem({ name: 'Stucco', category: 'altro', unit: 'h', priceCents: 100 });
  await ops.stageCatalogItem(entry, userId, { isNew: true });
  await offline.processQueue(userId, { manual: true });
  server.canDelete = false;
  const notices = [];
  const listen = event => notices.push(event.detail.message);
  window.addEventListener(offline.SYNC_DROPPED_EVENT, listen);
  await ops.removeCatalogItem(entry, userId);
  assert.equal(await offline.processQueue(userId, { manual: true }), 'confirmed');
  window.removeEventListener(offline.SYNC_DROPPED_EVENT, listen);
  const status = await offline.queueStatus(userId);
  assert.equal(status.count, 0);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /Stucco.*non è stata salvata: il tuo ruolo non lo permette/);
  // The server still has it: the next load brings it back on the device.
  assert.deepEqual((await ops.loadCatalog(userId)).items.map(item => item.name), ['Stucco']);
  server.canDelete = true;
  server.fail = { code: 'PGRST205' };
  assert.deepEqual(await ops.loadCatalog(userId), { items: [], state: 'unavailable', fresh: true });
  server.fail = null;
  await offline.setUserScope(undefined);
});
