// 0.0.4 back in scope (#62 C2, #61 C4, #66 C2, #54 C2): cantieri, prima/dopo, Andamento, modelli pronti.
// Pure domain on synthetic data, routes, outbox registration. No network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildCantiere, cantiereError, linkQuoteToSite, quoteInSite, quotesOfSite, siteKey, siteOfQuote, siteTitle, sortSites } from '../src/domain/workSites.ts';
import { beforeAfterPairs, beforeAfterPdfPage, galleryPhotos, pairSummary, setPhotoPhase } from '../src/domain/beforeAfter.ts';
import { andamento, periodRange, stateOf } from '../src/domain/andamento.ts';
import { commercialQuotes } from '../src/domain/commercialStats.ts';
import { TEMPLATE_STARTERS, templateFromStarter } from '../src/domain/templateStarters.ts';
import { quoteFromTemplate, templateNameError } from '../src/domain/templates.ts';
import { formatRoute, parseHash, parentRoute, defaultSection, documentTitle } from '../src/navigation/routes.ts';
import { normalizeWorkSite } from '../src/domain/workSite.ts';

const NOW = new Date('2026-12-22T09:00:00Z');
const site = (extra = {}) => buildCantiere({ name: '', address: 'Via del Mare 2', city: 'Genova', province: 'ge', ...extra }, { id: 's1', clientId: 'c1', now: NOW });

// ---- #62 cantieri -------------------------------------------------------------

test('cantiere: clean record, name or address required, title, order', () => {
  const s = site({ notes: '  chiavi dal portiere  ', zip: '' });
  assert.deepEqual({ ...s }, { id: 's1', clientId: 'c1', name: '', address: 'Via del Mare 2', city: 'Genova', province: 'GE', notes: 'chiavi dal portiere', status: 'active', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() });
  assert.equal(cantiereError({ name: ' ', address: '' }), 'Scrivi un nome o un indirizzo.');
  assert.equal(cantiereError({ name: 'Casa al mare', address: '' }), null);
  assert.equal(siteTitle(s), 'Via del Mare 2, Genova (GE)');
  assert.equal(siteTitle({ ...s, name: 'Casa al mare' }), 'Casa al mare');
  const edited = buildCantiere({ name: 'Ufficio', address: 'x', status: 'archived' }, { clientId: 'other', previous: s, now: new Date('2026-12-23T00:00:00Z') });
  assert.equal(edited.id, 's1'); assert.equal(edited.clientId, 'c1'); assert.equal(edited.createdAt, s.createdAt); assert.equal(edited.status, 'archived');
  assert.deepEqual(sortSites([{ ...s, id: 'a', name: 'Zeta', status: 'archived' }, { ...s, id: 'b', name: 'Beta' }, { ...s, id: 'c', name: 'Alfa' }]).map(x => x.id), ['c', 'b', 'a']);
});

test('quote ↔ cantiere: explicit link wins; old quotes match by address like the 0016 backfill', () => {
  const s = site();
  assert.equal(siteKey({ address: ' via del  Mare, 2 ', city: 'GENOVA' }), siteKey(s));
  const old = { id: 'q1', workSite: { address: 'via del mare 2', city: 'genova' } };
  const same = { id: 'q2', workSite: { address: 'Via del Mare 2', city: 'Genova', sameAsClient: true } };
  const other = { id: 'q3', workSite: { address: 'Via del Mare 2', city: 'Genova', siteId: 's2' } };
  const none = { id: 'q4' };
  assert.deepEqual(quotesOfSite([old, same, other, none], s).map(q => q.id), ['q1']);
  assert.equal(quoteInSite(other, { ...s, id: 's2' }), true);
  assert.equal(siteOfQuote(old, [s])?.id, 's1');
});

test('link and unlink keep the practical notes and leave a valid work site', () => {
  const s = site({ zip: '16100' });
  const quote = { id: 'q', type: 'GENERICA', rooms: [], discount: 0, totalCost: 0, workSite: { address: 'vecchio', sameAsClient: true, notes: 'citofono 3', province: 'TO' } };
  const linked = linkQuoteToSite(quote, s);
  assert.deepEqual(linked.workSite, { address: 'Via del Mare 2', notes: 'citofono 3', siteId: 's1', zip: '16100', city: 'Genova', province: 'GE' });
  assert.equal(normalizeWorkSite(linked.workSite).siteId, 's1', 'a 0.0.3-style normalisation keeps the link');
  const unlinked = linkQuoteToSite(linked, null);
  assert.equal(unlinked.workSite.siteId, undefined);
  assert.equal(unlinked.workSite.address, 'Via del Mare 2');
  assert.equal(linkQuoteToSite(quote, null), quote);
  assert.equal(quote.workSite.sameAsClient, true, 'input not mutated');
});

test('migration 0016 is additive, has a destructive down, and the outbox registers its operations', async () => {
  const up = readFileSync('database/migrations/0016_work_sites.sql', 'utf8');
  const down = readFileSync('database/migrations/0016_work_sites.down.sql', 'utf8');
  assert.match(up, /ENABLE ROW LEVEL SECURITY/);
  assert.match(up, /myllo_my_workspaces\('owner'\)/, 'only the Titolare deletes');
  assert.doesNotMatch(up, /UPDATE public\.quotes|ALTER TABLE public\.quotes/, 'quotes are never rewritten');
  assert.match(down, /^-- DISTRUTTIVO/);
  const workspace = readFileSync('src/Workspace.tsx', 'utf8');
  assert.match(workspace, /import '\.\/services\/outbox\/workSiteOps';/);
});

// ---- #61 prima/dopo -----------------------------------------------------------

const photoQuote = () => ({
  id: 'q', type: 'INTERNI', discount: 0, totalCost: 0,
  rooms: [
    { id: 'r1', name: 'Cucina', referencePhotos: [
      { id: 'p1', name: 'a.jpg', dataUrl: 'data:image/jpeg;base64,AA', phase: 'before' },
      { id: 'p2', name: 'b.jpg', dataUrl: 'data:image/jpeg;base64,AA', phase: 'after', caption: 'Finita' },
      { id: 'p3', name: 'c.jpg', dataUrl: '', attachmentId: 'att-3', visibility: 'internal', phase: 'after' },
      { id: 'p4', name: 'd.jpg', dataUrl: 'data:image/jpeg;base64,AA' },
    ] },
    { id: 'r2', name: 'Bagno', referencePhotos: [{ id: 'p5', name: 'e.jpg', dataUrl: 'data:,x', phase: 'before' }] },
  ],
  renderingPhotos: [{ id: 'x1', dataUrl: 'data:,y', description: 'Progetto' }],
});

test('gallery: every photo with its phase; pairs per room; internal photos never reach the PDF', () => {
  const quote = photoQuote();
  const photos = galleryPhotos(quote);
  assert.deepEqual(photos.map(p => `${p.key}:${p.phase ?? '-'}`), ['room:r1:p1:before', 'room:r1:p2:after', 'room:r1:p3:after', 'room:r1:p4:-', 'room:r2:p5:before', 'render:x1:-']);
  const pairs = beforeAfterPairs(photos);
  assert.deepEqual(pairs.map(p => [p.groupLabel, p.before?.key ?? null, p.after?.key ?? null]),
    [['Cucina', 'room:r1:p1', 'room:r1:p2'], ['Cucina', null, 'room:r1:p3'], ['Bagno', 'room:r2:p5', null]]);
  assert.equal(beforeAfterPdfPage(quote), null, 'off unless asked');
  const page = beforeAfterPdfPage({ ...quote, beforeAfterInPdf: true });
  assert.equal(page.title, 'PRIMA E DOPO');
  assert.deepEqual(page.rows.map(r => [r.before.key, r.after.key]), [['room:r1:p1', 'room:r1:p2']]);
  assert.deepEqual(pairSummary(photos), { complete: 1, marked: 4 });
  assert.equal(beforeAfterPdfPage({ ...quote, beforeAfterInPdf: true, rooms: [] }), null, 'no complete pair: no page');
});

test('setPhotoPhase: immutable, marks and unmarks room and rendering photos, unknown key is a no-op', () => {
  const quote = photoQuote();
  const marked = setPhotoPhase(quote, 'render:x1', 'after');
  assert.equal(marked.renderingPhotos[0].phase, 'after');
  assert.equal(quote.renderingPhotos[0].phase, undefined);
  const cleared = setPhotoPhase(quote, 'room:r1:p1', null);
  assert.equal('phase' in cleared.rooms[0].referencePhotos[0], false);
  assert.equal(cleared.rooms[1], quote.rooms[1], 'other rooms untouched');
  assert.equal(setPhotoPhase(quote, 'room:r9:p1', 'before'), quote);
  assert.equal(setPhotoPhase(quote, 'nonsense', 'before'), quote);
});

// ---- #66 andamento -------------------------------------------------------------

test('periods in Italian time: month, quarter, year, going back', () => {
  assert.deepEqual(periodRange('month', NOW), { from: '2026-12-01', to: '2026-12-31', label: 'dicembre 2026' });
  assert.deepEqual(periodRange('month', NOW, 12), { from: '2025-12-01', to: '2025-12-31', label: 'dicembre 2025' });
  assert.deepEqual(periodRange('quarter', NOW), { from: '2026-10-01', to: '2026-12-31', label: '4° trimestre 2026' });
  assert.deepEqual(periodRange('quarter', NOW, 4), { from: '2025-10-01', to: '2025-12-31', label: '4° trimestre 2025' });
  assert.deepEqual(periodRange('month', new Date('2027-03-10T12:00:00Z'), 1), { from: '2027-02-01', to: '2027-02-28', label: 'febbraio 2027' });
  assert.deepEqual(periodRange('year', NOW, 1), { from: '2025-01-01', to: '2025-12-31', label: '2025' });
  // 23:30 UTC on 30 Nov is already 1 Dec in Italy.
  assert.equal(periodRange('month', new Date('2026-11-30T23:30:00Z')).from, '2026-12-01');
});

test('andamento: base = sent in the period, conversion accepted ÷ sent, per-basis sums, filters, drill-down', () => {
  const q = (id, total, extra = {}) => ({ id, subject: `Lavoro ${id}`, date: '01/12/2026', type: 'INTERNI', rooms: [], discount: 0, totalCost: total, ...extra });
  const r = (quoteId, status, lastSentAt, extra = {}) => ({ quoteId, status, lastSentAt, ...extra });
  const clients = [{ info: { id: 'c1', name: 'Rota' }, quotes: [q('a', 100), q('b', 200), q('c', 300), q('d', 400), q('e', 50), q('f', 70)] }];
  const records = new Map([
    r('a', 'accepted', '2026-12-02T10:00:00Z'), r('b', 'sent', '2026-12-10T10:00:00Z', { validUntil: '2026-12-31' }),
    r('c', 'rejected', '2026-12-11T10:00:00Z'), r('d', 'sent', '2026-12-01T10:00:00Z', { validUntil: '2026-12-15' }),
    r('e', 'accepted', '2026-11-20T10:00:00Z'), r('f', 'draft', null),
  ].map(x => [x.quoteId, x]));
  const quotes = commercialQuotes(clients, records);
  const month = andamento(quotes, { period: 'month' }, NOW);
  assert.equal(month.sent.count, 4);
  assert.equal(month.accepted.count, 1);
  assert.equal(month.conversionPct, 25);
  assert.equal(month.rejected, 1);
  assert.equal(month.waiting, 2);
  assert.deepEqual(month.sent.amounts, [{ basis: 'esclusa', cents: 100000 }]);
  assert.deepEqual(month.accepted.amounts, [{ basis: 'esclusa', cents: 10000 }]);
  assert.deepEqual(month.list.map(x => x.quoteId), ['c', 'b', 'a', 'd'], 'newest send first');
  assert.deepEqual(andamento(quotes, { period: 'month', state: 'expired' }, NOW).list.map(x => x.quoteId), ['d']);
  assert.equal(stateOf(month.list.find(x => x.quoteId === 'b'), NOW), 'waiting');
  const quarter = andamento(quotes, { period: 'quarter' }, NOW);
  assert.equal(quarter.sent.count, 5); assert.equal(quarter.conversionPct, 40);
  const empty = andamento(quotes, { period: 'month', offset: 3 }, NOW);
  assert.equal(empty.sent.count, 0); assert.equal(empty.conversionPct, null, 'never 0% for an empty period');
});

// ---- #54 modelli pronti ---------------------------------------------------------

test('starters: four trades, valid names, no customer data, a usable quote, no duplicate names', () => {
  assert.deepEqual(TEMPLATE_STARTERS.map(s => s.id), ['interni', 'facciate', 'cartongesso', 'decorazioni']);
  let n = 0;
  const newId = () => `id-${++n}`;
  for (const starter of TEMPLATE_STARTERS) {
    const template = templateFromStarter(starter, [], { now: NOW, newId });
    assert.equal(templateNameError(template.name), null);
    assert.deepEqual(Object.keys(template.content).sort(), ['rooms', 'subject', 'workItems']);
    const quote = quoteFromTemplate(template, { now: NOW, newId });
    assert.ok(quote.totalCost >= 0 && quote.workItems.length === 4);
    assert.equal(quote.workSite, undefined);
  }
  assert.equal(templateFromStarter(TEMPLATE_STARTERS[0], ['imbianchino · interni']).name, 'Imbianchino · interni (2)');
});

// ---- routes ---------------------------------------------------------------------

test('routes: cantieri, foto prima/dopo, andamento round-trip with parents and titles', () => {
  const routes = [
    [{ name: 'client-sites', clientId: 'c1' }, '#/clienti/c1/cantieri', { name: 'client', clientId: 'c1' }, 'clients', 'Cantieri · Myllo'],
    [{ name: 'site', clientId: 'c1', siteId: 's1' }, '#/clienti/c1/cantieri/s1', { name: 'client-sites', clientId: 'c1' }, 'clients', 'Cantiere · Myllo'],
    [{ name: 'quote-photos', quoteId: 'q1' }, '#/preventivi/q1/foto', { name: 'quote', quoteId: 'q1' }, 'quotes', 'Prima e dopo · Myllo'],
    [{ name: 'stats' }, '#/andamento', { name: 'home' }, 'home', 'Andamento · Myllo'],
  ];
  for (const [route, hash, parent, section, title] of routes) {
    assert.equal(formatRoute(route), hash);
    assert.deepEqual(parseHash(hash), route);
    assert.deepEqual(parentRoute(route), parent);
    assert.equal(defaultSection(route), section);
    assert.equal(documentTitle(route), title);
  }
  for (const hash of ['#/andamento/x', '#/preventivi/q1/foto/x', '#/clienti/c1/cantieri/s1/x']) assert.equal(parseHash(hash).name, 'not-found');
});
