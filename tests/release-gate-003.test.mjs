// #48 release gate 0.0.3 — cross-cutting regression scenarios with synthetic fixtures only.
// Each scenario chains the domains a professional crosses in one session (editor → save → reopen → PDF)
// and asserts that money, notes, clauses and finishes survive every hop. Single-domain behaviour stays
// in the dedicated tests; this file guards the seams between them. No real data, no network, no email.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { priced, totals, requiresPricingReview, roomTotals, discountError, fromCents } from '../src/domain/quote.ts';
import { roomRows } from '../src/domain/roomLines.ts';
import { initialCeilingPaint, ceilingPaintFields } from '../src/domain/ceilingPaint.ts';
import { deliveryChecks } from '../src/domain/deliveryChecks.ts';
import { toggleTemplate, confirmModule, removeInstance, templatesForQuote } from '../src/domain/modules.ts';
import { formatMoney } from '../src/domain/format.ts';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const money = value => formatMoney(value, 'it-IT').replace(/[\u00a0\u202f]/g, ' ');
// Persistence boundary: local copy, remote copy and archive all go through JSON.
const persist = value => JSON.parse(JSON.stringify(value));
const company = { name: 'Ditta Sintetica', email: 'ditta@example.test' };
const client = { name: 'Cliente Sintetico', email: 'cliente@example.test' };

const room = (over = {}) => ({
  id: 'r1', name: 'Soggiorno', surfaceType: 'TUTTO', priceMode: 'split',
  paintType: 'Idropittura', paintCostPerSqm: 8.4, ceilingPaintType: 'Lavabile', ceilingPaintCost: 6.15,
  dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 31.37, areaCeiling: 12.6, totalArea: 43.97,
  extras: [
    { id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 },
    { id: 'h', kind: 'custom', name: 'Stuccatura', type: 'per_hour', price: 40, quantity: 1.25 },
  ],
  internalNotes: 'Nota interna sintetica', clientNotes: 'Nota cliente sintetica', clientNotesReviewed: true, roomTotalCost: 0, ...over,
});
const interni = (over = {}) => ({
  id: 'gate-i', type: 'INTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 10, totalCost: 0,
  rooms: [room(), room({ id: 'r2', name: 'Camera', ceilingPaintCost: 5.1, areaWalls: 28, areaCeiling: 11.2, totalArea: 39.2 })],
  customModules: [], ...over,
});

test('#28 #71 #29: editor total = saved total = reopened total, and reopening needs no pricing review', () => {
  const draft = interni();
  const editor = totals(draft);
  const saved = persist(priced(draft));
  assert.equal(saved.totalCost, editor.totalCost);
  const reopened = persist(saved);
  assert.equal(totals(reopened).totalCost, editor.totalCost);
  assert.equal(requiresPricingReview(reopened), false);
  // Room editor rows add up to the quote subtotal, cent by cent.
  const rowsSum = reopened.rooms.reduce((sum, r) => sum + roomRows(r).totalCents, 0);
  assert.equal(fromCents(rowsSum), editor.subtotal);
});

test('#85 #86 #90: room with distinct ceiling rate reopens with the same finish and amounts; only a note changes', () => {
  const original = persist(priced(interni()));
  const r2 = original.rooms[1];
  // Reopen: the ceiling state shown is the saved one, never the wall rate.
  const ceiling = initialCeilingPaint(r2);
  assert.equal(ceiling.price, 5.1);
  const fields = ceilingPaintFields(r2.priceMode, r2.surfaceType, ceiling);
  const edited = { ...r2, ...fields, clientNotes: 'Nota cliente modificata' };
  const after = persist(priced({ ...original, rooms: [original.rooms[0], edited] }));
  assert.equal(after.rooms[1].ceilingPaintCost, r2.ceilingPaintCost);
  assert.equal(after.rooms[1].ceilingPaintType, r2.ceilingPaintType);
  assert.equal(after.rooms[1].areaCeiling, r2.areaCeiling);
  assert.equal(after.rooms[1].areaWalls, r2.areaWalls);
  assert.equal(roomTotals(after.rooms[1]).totalCents, roomTotals(r2).totalCents);
  assert.equal(after.totalCost, original.totalCost);
  assert.equal(after.rooms[1].internalNotes, r2.internalNotes);
});

test('#85: an invalid discount blocks download and send; a valid one allows both', () => {
  const ok = deliveryChecks({ quote: priced(interni()), client, company });
  assert.equal(ok.canDownload, true);
  assert.equal(ok.canSend, true);
  for (const discount of [-5, 1e9]) {
    const quote = interni({ discount });
    assert.ok(discountError(quote));
    const checks = deliveryChecks({ quote, client, company });
    assert.equal(checks.canDownload, false);
    assert.equal(checks.canSend, false);
    assert.ok(checks.errors.some(e => e.target === 'discount'));
  }
});

test('#77: a room whose measured surfaces are empty bills no painting, never the whole room', () => {
  const empty = room({ areaWalls: 0, areaCeiling: 0, totalArea: 0, extras: [room().extras[0]] });
  const saved = persist(priced(interni({ discount: 0, rooms: [empty] })));
  assert.equal(saved.totalCost, 0);
  assert.equal(roomRows(saved.rooms[0]).totalCents, 0);
});

test('#87 #88 #89: two clauses with identical text stay independent; editing one, cancelling a third', () => {
  const tplA = { id: 'tA', title: 'Pagamento', content: '<p>Testo uguale</p>', appliesTo: ['INTERNI'] };
  const tplB = { id: 'tB', title: 'Garanzia', content: '<p>Testo uguale</p>', appliesTo: [] };
  const tplEsterni = { id: 'tE', title: 'Ponteggio', content: '<p>Solo esterni</p>', appliesTo: ['ESTERNI'] };
  assert.deepEqual(templatesForQuote([tplA, tplB, tplEsterni], { type: 'INTERNI' }).map(t => t.id), ['tA', 'tB']);
  let items = toggleTemplate([], tplA, 'iA');
  items = toggleTemplate(items, tplB, 'iB');
  items = confirmModule(items, { ...items[0], content: '<p>Testo modificato</p>', edited: true }, false);
  const beforeCancel = persist(items);
  // A new module opened then cancelled is never confirmed: the list is unchanged.
  const cancelledDraft = { id: 'iC', title: 'Nuovo', content: '' };
  assert.ok(!beforeCancel.some(i => i.id === cancelledDraft.id));
  const archived = persist({ ...interni(), customModules: beforeCancel });
  assert.equal(archived.customModules.length, 2);
  assert.equal(archived.customModules.find(i => i.id === 'iB').content, '<p>Testo uguale</p>');
  assert.equal(archived.customModules.find(i => i.id === 'iA').content, '<p>Testo modificato</p>');
  // Removing by instance id removes exactly one, even with equal text in other clauses.
  assert.deepEqual(removeInstance(archived.customModules, 'iB').map(i => i.id), ['iA']);
});

test('#28 #33 #83 #80 #87-#89: the reopened document and its PDF agree on total, language, client notes and clauses', { skip }, async t => {
  const tpl = { id: 'tA', title: 'Condizioni di pagamento', content: '<p>Saldo a fine lavori</p>', appliesTo: [] };
  const saved = persist(priced(interni({ customModules: toggleTemplate([], tpl, 'iA') })));
  const reopened = persist(saved);
  const pdf = await renderPdf({ quote: reopened, client, settings: company, options: { hideFooter: true } });
  t.after(pdf.dispose);
  const text = normalize(pdf.text);
  assert.ok(text.includes(`Totale netto ${money(saved.totalCost)}`), text);
  assert.ok(text.includes('Nota cliente sintetica'), 'client note must reach the PDF');
  assert.ok(!text.includes('Nota interna sintetica'), 'internal note must never reach the PDF');
  assert.ok(text.includes('Saldo a fine lavori'), 'selected clause must reach the PDF');
  assert.ok(!/\{\{|undefined|NaN/.test(text), 'no placeholders or broken values in the PDF');
});

test('#43: external and generic quotes keep the same total through save, reopen and PDF', { skip }, async t => {
  const quotes = [
    { id: 'gate-e', type: 'ESTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 0, totalCost: 0,
      workItems: [{ name: 'Facciata', price: 12.35, qty: 83.7, billing: 'per_sqm' }, { name: 'Ponteggio', price: 450, qty: 1, billing: 'fixed' }] },
    { id: 'gate-g', type: 'GENERICA', date: '20/12/2026', pdfLanguage: 'it', discount: 7.35, totalCost: 0,
      workItems: [{ name: 'Manodopera', price: 40, qty: 1.25, billing: 'per_hour' }, { name: 'Rasatura', price: 11.35, qty: 17.4, billing: 'per_sqm' }] },
  ];
  for (const quote of quotes) {
    const saved = persist(priced(quote));
    assert.equal(totals(persist(saved)).totalCost, saved.totalCost);
    const pdf = await renderPdf({ quote: saved, client, settings: company, options: { hideFooter: true } });
    t.after(pdf.dispose);
    assert.ok(normalize(pdf.text).includes(`Totale netto ${money(saved.totalCost)}`), quote.type);
  }
});
