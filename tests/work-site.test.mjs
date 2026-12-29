// #62 «Indirizzo del lavoro»: normalization, maps link, PDF, revision snapshot, component and the
// compatibility rule (schemaVersion 1: a 0.0.3 build writes the field back). Synthetic data only.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { addressLine, differsFromClient, mapsPlatform, mapsUrl, normalizeWorkSite, printedWorkSite } from '../src/domain/workSite.ts';
import { buildRevision, hasUnsentChanges, quoteSnapshot } from '../src/domain/revisionSnapshot.ts';
import { quoteRevision } from '../src/domain/quoteRevision.ts';
import { inspectQuoteRecord, parseQuoteRow, quoteSchemaVersionForWrite } from '../src/services/contracts/records.ts';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const client = { name: 'Cliente Sintetico', address: 'Via Roma 1', zip: '10100', city: 'Torino', province: 'TO' };
const site = { address: 'Corso Cantiere 7', zip: '20100', city: 'Milano', province: 'MI', notes: 'Citofono Sintetici, terzo piano' };
const quote = (patch = {}) => ({
  id: '11111111-1111-4111-8111-111111111111', quoteNumber: '7', date: '22/12/2026', type: 'GENERICA', discount: 0, totalCost: 10,
  rooms: [], workItems: [{ name: 'Voce', price: 10, qty: 1, billing: 'fixed' }], ...patch,
});

test('normalize: trims, drops empty fields, returns undefined when there is nothing', () => {
  assert.deepEqual(normalizeWorkSite({ address: '  Via   Po 2 ', city: ' ', province: 'to', notes: '  piano 2\ncitofono  ', sameAsClient: false, future: 1 }),
    { address: 'Via Po 2', province: 'TO', notes: 'piano 2\ncitofono', future: 1 });
  for (const empty of [undefined, null, 'x', [], {}, { address: '  ', sameAsClient: false, notesInPdf: true }]) assert.equal(normalizeWorkSite(empty), undefined);
  assert.deepEqual(normalizeWorkSite({ address: '', sameAsClient: true }), { address: '', sameAsClient: true });
  assert.equal(addressLine(site), 'Corso Cantiere 7, 20100 Milano (MI)');
});

test('same as the customer: flag, empty or the same address written differently', () => {
  assert.equal(differsFromClient(undefined, client), false);
  assert.equal(differsFromClient({ ...site, sameAsClient: true }, client), false);
  assert.equal(differsFromClient({ address: 'via roma, 1', city: 'TORINO' }, client), false);
  assert.equal(differsFromClient({ address: '', notes: 'solo note' }, client), false);
  assert.equal(differsFromClient(site, client), true);
  assert.equal(differsFromClient({ address: 'Via Roma 1', city: 'Moncalieri' }, client), true);
  assert.deepEqual(printedWorkSite(site, client), { address: 'Corso Cantiere 7, 20100 Milano (MI)', notes: '' });
  assert.equal(printedWorkSite({ ...site, notesInPdf: true }, client).notes, site.notes);
  assert.equal(printedWorkSite({ ...site, notesInPdf: true, sameAsClient: true }, client).notes, '');
});

test('maps link per platform, encoded, without API keys', () => {
  const q = encodeURIComponent('Corso Cantiere 7, 20100 Milano (MI)');
  assert.equal(mapsUrl(site), `https://www.google.com/maps/search/?api=1&query=${q}`);
  assert.equal(mapsUrl(site, 'apple'), `https://maps.apple.com/?q=${q}`);
  assert.equal(mapsUrl(site, 'android'), `geo:0,0?q=${q}`);
  assert.equal(mapsUrl('Via A & B #2', 'apple'), 'https://maps.apple.com/?q=Via%20A%20%26%20B%20%232');
  assert.equal(mapsUrl({ address: ' ' }), null);
  assert.doesNotMatch(mapsUrl(site), /key=/);
  assert.equal(mapsPlatform('Mozilla/5.0 (Linux; Android 14)'), 'android');
  assert.equal(mapsPlatform('Mozilla/5.0 (iPhone)'), 'apple');
  assert.equal(mapsPlatform('Mozilla/5.0 (Macintosh)', 5), 'apple');
  assert.equal(mapsPlatform('Mozilla/5.0 (Macintosh)', 0), 'web');
});

const pdfText = async (workSite, patch = {}) => {
  const pdf = await renderPdf({ quote: quote({ workSite, ...patch }), client, settings: { name: 'Bottega Sintetica' } });
  try { return normalize(pdf.text); } finally { await pdf.dispose(); }
};

test('PDF: «Luogo dei lavori» only when different, notes only when marked', { skip, timeout: 60_000 }, async () => {
  const printed = await pdfText(site);
  assert.match(printed, /Luogo dei lavori: Corso Cantiere 7, 20100 Milano/);
  assert.doesNotMatch(printed, /Citofono|Note sul luogo/);
  assert.match(await pdfText({ ...site, notesInPdf: true }), /Note sul luogo: Citofono Sintetici, terzo piano/);
  for (const none of [undefined, { ...site, sameAsClient: true, notesInPdf: true }, { address: 'Via Roma 1', city: 'Torino', notes: 'Citofono' }]) {
    assert.doesNotMatch(await pdfText(none), /Luogo dei lavori|Citofono|Corso Cantiere/);
  }
});

test('PDF in English: translated label, address untouched', { skip, timeout: 60_000 }, async () => {
  const text = await pdfText(site, { pdfLanguage: 'en' });
  assert.match(text, /Work site: Corso Cantiere 7, 20100 Milano/);
  assert.doesNotMatch(text, /Luogo dei lavori|Citofono/);
});

test('revision snapshot: internal notes stripped, marked notes kept, address kept', () => {
  const working = quote({ workSite: site });
  const snapshot = quoteSnapshot(working);
  assert.equal(snapshot.workSite.address, site.address);
  assert.equal('notes' in snapshot.workSite, false);
  assert.equal(working.workSite.notes, site.notes, 'the working copy is not touched');
  const payload = buildRevision({ id: '22222222-2222-4222-8222-222222222222', quote: working, client, company: null, channel: 'link', sentAt: '2026-12-22T10:00:00Z' });
  assert.doesNotMatch(JSON.stringify(payload), /Citofono/);
  assert.equal(quoteSnapshot(quote({ workSite: { ...site, notesInPdf: true } })).workSite.notes, site.notes);
  assert.equal('workSite' in quoteSnapshot(quote()), false);
  assert.equal(hasUnsentChanges(snapshot, quote({ workSite: { ...site, notes: 'altro' } })), false, 'an internal note is not an unsent change');
  assert.equal(hasUnsentChanges(snapshot, quote({ workSite: { ...site, address: 'Via Nuova 1' } })), true);
});

test('a change of work site is a change of the document; documents without it keep their revision', () => {
  assert.equal(quoteRevision(quote()), quoteRevision(quote({ workSite: undefined })));
  assert.notEqual(quoteRevision(quote({ workSite: site })), quoteRevision(quote()));
  assert.notEqual(quoteRevision(quote({ workSite: site })), quoteRevision(quote({ workSite: { ...site, notes: 'x' } })));
});

const row = data => ({ id: data.id, client_id: 'c1', quote_number: 7, quote_data: data });

test('schemaVersion stays 1: no amount changes, and reading keeps the nested field', () => {
  const stored = { ...quote({ workSite: { ...site, notesInPdf: true } }), schemaVersion: 1 };
  assert.equal(quoteSchemaVersionForWrite(stored), 1);
  assert.equal(inspectQuoteRecord(stored), null);
  assert.deepEqual(parseQuoteRow(row(stored)).quote.workSite, stored.workSite);
});

// The real 0.0.3 build (release commit): read → edit → save keeps `workSite`. Skipped on shallow clones.
const RELEASE_003 = 'ce6eb1b';
const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const has003 = (() => { try { git('cat-file', '-e', `${RELEASE_003}^{commit}`); return true; } catch { return false; } })();

test('0.0.3 build opens, edits and saves without losing workSite', { skip: has003 ? false : 'release commit not available' }, async () => {
  const files = new Set(git('ls-tree', '-r', '--name-only', RELEASE_003).split('\n'));
  const out = await build({
    entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm', logLevel: 'silent',
    plugins: [{
      name: 'release-0.0.3',
      setup(b) {
        b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const dataApi = { from: t => globalThis.__api003(t) }; export const neonAuth = {};' }));
        b.onResolve({ filter: /^\.|^src\/services\/db\.ts$/ }, args => {
          const base = args.kind === 'entry-point' ? args.path : posix.join(posix.dirname(args.importer), args.path);
          const path = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(file => files.has(file));
          return { path, namespace: 'git' };
        });
        b.onLoad({ filter: /.*/, namespace: 'git' }, args => ({ contents: git('show', `${RELEASE_003}:${args.path}`), loader: args.path.endsWith('x') ? 'tsx' : 'ts' }));
      },
    }],
  });
  const old = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const stored = { ...quote({ workSite: { ...site, sameAsClient: false, notesInPdf: true } }), schemaVersion: 1 };
  let written;
  globalThis.__api003 = table => {
    const answer = data => {
      const chain = { eq: () => chain, match: () => chain, select: () => chain, order: async () => ({ data }), single: async () => ({ data: data[0] }), maybeSingle: async () => ({ data: data[0] }) };
      return chain;
    };
    return {
      select: () => answer(table === 'clients' ? [{ id: 'c1', name: 'Cliente' }] : [row(structuredClone(stored))]),
      update: payload => { written = payload.quote_data; return answer([{ id: stored.id, quote_number: 7 }]); },
    };
  };
  const [read] = await old.getClientsWithQuotes('synthetic-owner');
  await old.updateQuote({ ...read.quotes[0], subject: 'Modificato dalla 0.0.3' }, 'synthetic-owner');
  assert.equal(written.subject, 'Modificato dalla 0.0.3');
  assert.deepEqual(written.workSite, stored.workSite);
});

const bundle = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { WorkSiteFields } from '../src/components/WorkSiteFields.tsx';
      export const render = props => renderToStaticMarkup(createElement(WorkSiteFields, { clientAddress: 'Via Roma 1', onChange: () => {}, ...props }));
    `,
    resolveDir: new URL('.', import.meta.url).pathname, loader: 'tsx',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'],
});
const file = new URL('./.work-site.bundle.mjs', import.meta.url);
writeFileSync(file, bundle.outputFiles[0].text);
const { render } = await import(file.href).finally(() => rmSync(file, { force: true }));

test('component: closed by default, open with a different address, nothing when read-only and empty', () => {
  for (const value of [undefined, { address: '', sameAsClient: true }]) {
    const closed = render({ value });
    assert.match(closed, /Aggiungi luogo dei lavori/);
    assert.doesNotMatch(closed, /<input|<textarea/);
    assert.equal(render({ value, readOnly: true }), '');
  }
  const open = render({ value: site });
  assert.match(open, /Indirizzo del lavoro/);
  assert.match(open, /Indicazioni sul posto \(piano, citofono, accesso\)/);
  assert.match(open, /Le indicazioni restano a te/);
  assert.match(open, /Apri in Mappe/);
  const locked = render({ value: site, readOnly: true });
  assert.match(locked, /Corso Cantiere 7, 20100 Milano \(MI\)/);
  assert.doesNotMatch(locked, /<input/);
});
