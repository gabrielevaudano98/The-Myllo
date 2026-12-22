// Import and export of customers and of the impresa's data (#65, #63). Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

const compiled = await build({
  stdin: {
    contents: ["export * from '../src/domain/clientImport.ts';", "export * from '../src/services/exportWorkspace.ts';",
      "export * as offline from '../src/services/offline.ts';", "export * from '../src/services/outbox/importOps.ts';",
      "export { parseCsv } from '../src/domain/csv.ts';"].join('\n'),
    resolveDir: `${process.cwd()}/tests`, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', logLevel: 'silent',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'client', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const dataApi = {}; export const neonAuth = {};' }));
  } }],
});
const lib = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const { autoMap, buildPreview, planImport, readImportFile, clientsCsv, quotesCsv, exportFile, createExportApi, offline } = lib;

const bytes = text => new TextEncoder().encode(text);
const preview = (text, existing = []) => {
  const read = readImportFile(bytes(text));
  assert.ok(read.table, read.fileError);
  return buildPreview(read.table, autoMap(read.table.headers), existing);
};
let n = 0;
const ids = { newId: () => `new-${++n}`, now: () => new Date('2026-12-01T10:00:00Z') };
const person = extra => ({ id: 'c', name: '', address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', createdAt: '2026-01-01', pdfLanguage: 'it', ...extra });

const dumpOf = (clients, quotes = []) => ({ app: 'Myllo', formatVersion: 1, exportedAt: '2026-12-01T10:00:00Z', settings: null, clients, quotes, catalog: [], templates: [] });

test('round trip: +39, -5,50, =SOMMA, accents, quotes and empty fields survive export and import', () => {
  const source = person({
    name: '=SOMMA(A1:A2)', phone: '+39 333 1234567', address: '-5,50', city: 'Forlì; «Città» "vecchia"', zip: '00100', email: '', taxId: '@x',
  });
  const plain = person({ id: 'd', name: 'Nicolò D’Angelo "Niko"', phone: '' });
  const csv = clientsCsv(dumpOf([source, plain, { ...person({ id: 'e', name: 'Cestinato' }), deletedAt: '2026-01-01' }]));
  assert.ok(csv.startsWith('\uFEFFNome;Telefono;'));
  assert.ok(csv.includes("'=SOMMA(A1:A2)") && csv.includes("'+39 333 1234567") && csv.includes("'-5,50"), 'formulas are neutralised');
  const rows = preview(csv);
  assert.deepEqual(rows.map(r => r.errors), [[], []]);
  const plan = planImport(rows, {}, [], ids);
  for (const [i, original] of [source, plain].entries()) {
    const { name, phone, address, city, zip, email, taxId, province } = plan.changes[i].client;
    assert.deepEqual({ name, phone, address, city, zip, email, taxId, province },
      (({ name, phone, address, city, zip, email, taxId, province }) => ({ name, phone, address, city, zip, email, taxId, province }))(original));
  }
});

test('quotes summary: amounts are numbers with a decimal comma, text is neutralised, trash left out', () => {
  const csv = quotesCsv(dumpOf([person({ id: 'c', name: 'Rossi; Mario' })], [
    { id: 'q', clientId: 'c', quoteNumber: '7', status: 'sent', createdAt: '', data: { date: '01/12/2026', subject: '=1+1', type: 'INTERNI', totalCost: -5.5 } },
    { id: 'z', clientId: 'c', quoteNumber: '8', status: null, createdAt: '', deletedAt: 'x', data: {} },
  ]));
  const rows = lib.parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.ok(csv.includes(';-5,50\r\n'), 'a negative number is not prefixed');
  assert.deepEqual(rows[1], ['7', '01/12/2026', 'Rossi; Mario', '=1+1', 'Interni', 'Inviato', '-5,50']);
});

test('a damaged or binary file yields no rows', () => {
  for (const input of [
    bytes('Nome;Telefono\r\nRossi;"333\r\nVerdi;334\r\n'),
    new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]),
    new Uint8Array([0x4e, 0x6f, 0x00, 0x01]),
    bytes('Nome;Telefono\r\n'),
    bytes(''),
    new Uint8Array(2_000_001),
  ]) {
    const read = readImportFile(input);
    assert.ok(read.fileError, 'file error');
    assert.equal(read.table, undefined);
  }
  assert.ok(readImportFile(bytes('Nome;Note\r\nTubo da 5";ok\r\n')).table, 'a quote inside a field is data');
});

test('headers are detected, rows report their own errors, Windows-1252 and split names work', () => {
  const read = readImportFile(Buffer.from('Cognome;Nome;Cellulare;E-mail;Via;Comune;CAP;Prov;Partita IVA\r\nRossi;Anna;333 1234567;a@b.it;Via Roma 1;Cant\u00f9;9100;mi;123\r\n', 'latin1'));
  const [row] = buildPreview(read.table, autoMap(read.table.headers), []);
  assert.deepEqual(row.draft, { name: 'Anna Rossi', phone: '333 1234567', email: 'a@b.it', address: 'Via Roma 1', city: 'Cantù', zip: '09100', province: 'MI', taxId: '123' });
  const errors = preview('Nome,Telefono,Email\n,333,x\nBo,3.93E+11,\nUno,333 444555,,extra\n').map(r => r.errors);
  assert.deepEqual(errors[0], ['Manca il nome', 'Email non valida', 'Telefono non valido']);
  assert.match(errors[1][0], /formato scientifico/);
  assert.match(errors[2][0], /Più colonne/);
});

test('duplicates: same phone, email or name; skip by default, merge fills only empty fields, or import anyway', () => {
  const existing = [person({ id: 'old', name: 'Mario Rossi', phone: '+39 333 1234567', city: 'Como' })];
  const rows = preview('Nome;Telefono;Email;Città\nM. Rossi;3331234567;m@r.it;Lecco\nmario  ROSSI;;;\nBianchi;02 1234567;;\nBianchi;02 1234567;b@b.it;\n', existing);
  assert.deepEqual(rows.map(r => r.duplicate && [r.duplicate.id ?? `riga ${r.duplicate.line}`, r.duplicate.reasons]),
    [['old', ['phone']], ['old', ['name']], undefined, ['riga 4', ['phone', 'name']]]);
  const untouched = planImport(rows, {}, existing, ids);
  assert.deepEqual([untouched.created, untouched.merged, untouched.skipped], [1, 0, 3]);
  const merged = planImport(rows, { 2: 'merge', 5: 'merge' }, existing, ids);
  assert.deepEqual([merged.created, merged.merged, merged.skipped], [1, 1, 1]);
  const [update, create] = merged.changes;
  assert.equal(update.operation, 'updateClient');
  assert.deepEqual([update.client.city, update.client.email, update.client.phone], ['Como', 'm@r.it', '+39 333 1234567']);
  assert.equal(create.operation, 'createClient');
  assert.equal(create.client.email, 'b@b.it', 'a later row completes a customer of the same file');
  assert.equal(planImport(rows, { 2: 'create' }, existing, ids).created, 2);
});

test('import staging is all or nothing', async () => {
  const userId = 'u-import';
  await offline.setUserScope(userId);
  await offline.initDB(userId);
  const change = client => ({ client, operation: 'createClient' });
  const broken = person({ id: 'b', name: 'B' });
  broken.name = () => {}; // cannot be stored: fails in the middle of the batch
  await assert.rejects(lib.stageClientImport([change(person({ id: 'a', name: 'A' })), change(broken)], userId));
  assert.equal(await offline.pendingCount(userId), 0);
  assert.deepEqual(await offline.getAllClientsWithQuotes(userId), []);
  let reloads = 0;
  window.addEventListener('myllo:records-changed', () => reloads++);
  await lib.stageClientImport([change(person({ id: 'a', name: 'A' })), change(person({ id: 'c', name: 'C' }))], userId);
  assert.equal(await offline.pendingCount(userId), 2);
  assert.equal((await offline.getAllClientsWithQuotes(userId)).length, 2);
  assert.equal(reloads, 1);
  await offline.deleteOwnDatabase(userId);
  assert.ok(!(await indexedDB.databases()).some(db => db.name === `the_myllo_offline_${userId}`), 'local copy removed');
});

function fakeClient(tables, rpcAnswers = {}) {
  const calls = [];
  return {
    calls,
    rpc(fn, args) { calls.push({ rpc: fn, args }); return Promise.resolve(rpcAnswers[fn] ?? { data: null, error: null }); },
    from(table) {
      const call = { table, filters: [] };
      calls.push(call);
      let range = [0, Infinity];
      const columns = [];
      const q = {
        select(list) { columns.push(...list.split(',').map(c => c.trim())); call.columns = list; return q; },
        eq(column, value) { call.filters.push([column, value]); return q; },
        order() { return q; },
        range(from, to) { range = [from, to]; return q; },
        then(resolve) {
          const rows = (tables[table] ?? []).filter(row => call.filters.every(([c, v]) => row[c] === v));
          const data = rows.slice(range[0], range[1] + 1).map(row => Object.fromEntries(columns.map(c => {
            const [alias, source = alias] = c.split(':');
            return [alias, row[source]];
          })));
          return Promise.resolve({ data, error: null, count: rows.length }).then(resolve);
        },
      };
      return q;
    },
  };
}

test('export: only the workspace rows, listed columns, no tokens; recorded with the audit RPC', async () => {
  const both = row => [{ ...row, workspace_id: 'ws_a' }, { ...row, id: `${row.id}-b`, quote_id: 'q-b', workspace_id: 'ws_b', name: 'ALTRA', settings: { name: 'ALTRA' } }];
  const client = fakeClient({
    clients: [...both({ id: 'c', name: 'Mio', user_id: 'secret-user' }), { id: 'c2', name: 'Secondo', workspace_id: 'ws_a' }],
    quotes: both({ id: 'q', client_id: 'c', quote_number: 3, quote_data: { subject: 'S', shares: [{ token: 'T', token_hash: 'H' }] } }),
    company_settings: both({ id: 's', settings: { name: 'Mia' } }),
    quote_status: both({ id: 's', quote_id: 'q', status: 'sent' }),
    catalog_items: both({ id: 'i', name: 'Voce' }),
    quote_templates: both({ id: 't', name: 'Modello' }),
  });
  const api = createExportApi(client, 1); // one row per page: paging is followed to the end
  const dump = await api.gather(['workspace_id', 'ws_a'], { trash: true, now: new Date('2026-12-01T10:00:00Z') });
  assert.deepEqual(dump.clients.map(c => c.id), ['c', 'c2']);
  assert.deepEqual([dump.quotes.length, dump.quotes[0].status, dump.catalog.length, dump.templates.length, dump.settings.name], [1, 'sent', 1, 1, 'Mia']);
  const json = exportFile(dump, 'full_json');
  assert.equal(json.filename, 'myllo-dati-2026-12-01.json');
  assert.ok(!/ALTRA|secret-user|token|"T"|"H"/.test(json.text), json.text);
  for (const call of client.calls.filter(c => c.table)) assert.deepEqual(call.filters, [['workspace_id', 'ws_a']], call.table);
  await api.record(['workspace_id', 'ws_a'], 'full_json');
  assert.deepEqual(client.calls.at(-1), { rpc: 'myllo_record_export', args: { p_workspace_id: 'ws_a', p_kind: 'full_json' } });
});

test('a refused audit stops the export; closing the account explains a refusal', async () => {
  const api = createExportApi(fakeClient({}, {
    myllo_record_export: { error: { code: '42501' } },
    myllo_delete_workspace: { error: { code: '42501', message: 'myllo:not_creator' } },
  }));
  await assert.rejects(api.record(['workspace_id', 'ws_a'], 'clients_csv'));
  await assert.rejects(api.deleteWorkspace('ws_a'), /Solo chi ha creato/);
  await createExportApi(fakeClient({}, { myllo_record_export: { error: { code: 'PGRST202' } } })).record(['workspace_id', 'ws_a'], 'clients_csv');
});
