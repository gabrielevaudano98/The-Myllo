// #28: one pricing domain. The same total must come out of the archive list / home (stored total
// written by `priced`), the editor (`totals`), the room editor (`roomRows`) and the PDF text.
// Also covers the money policy: cent-safe sums, zero vs absent quantity, 1,25 h × 40 €, validation.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { cents, fromCents, priced, requiresPricingReview, roomTotals, sumMoney, totals, workLine, discountError } from '../src/domain/quote.ts';
import { extraIssue, roomRows, rowsCents } from '../src/domain/roomLines.ts';
import { PAINTING_NAME } from '../src/domain/quote.ts';
import { formatMoney } from '../src/domain/format.ts';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const money = value => formatMoney(value, 'it-IT').replace(/[\u00a0\u202f]/g, ' ');

const room = extras => ({
  id: 'r', name: 'Salotto', surfaceType: 'TUTTO', priceMode: 'split', paintType: 'Idropittura', ceilingPaintType: 'Idropittura',
  paintCostPerSqm: 8.4, ceilingPaintCost: 6.15, dimensions: { length: 0, width: 0, height: 0 },
  areaWalls: 31.37, areaCeiling: 12.6, totalArea: 43.97, extras, roomTotalCost: 0,
});
const quotes = {
  INTERNI: { id: 'i', type: 'INTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 10, totalCost: 0, rooms: [
    room([{ id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 }, { id: 'h', kind: 'custom', name: 'Stuccatura', type: 'per_hour', price: 40, quantity: 1.25 }]),
    room([{ id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 }, { id: 'c', kind: 'custom', name: 'Lampadari', type: 'fixed', price: 45.5, quantity: 3 }]),
  ] },
  ESTERNI: { id: 'e', type: 'ESTERNI', date: '20/12/2026', pdfLanguage: 'it', discount: 0, totalCost: 0, workItems: [
    { name: 'Facciata', price: 12.35, qty: 83.7, billing: 'per_sqm' }, { name: 'Ponteggio', price: 450, qty: 1, billing: 'fixed' }] },
  GENERICA: { id: 'g', type: 'GENERICA', date: '20/12/2026', pdfLanguage: 'it', discount: 7.35, totalCost: 0, workItems: [
    { name: 'Manodopera', price: 40, qty: 1.25, billing: 'per_hour' }, { name: 'Zero', price: 99, qty: 0, billing: 'fixed' }, { name: 'Rasatura', price: 11.35, qty: 17.4, billing: 'per_sqm' }] },
};

for (const [name, raw] of Object.entries(quotes)) {
  test(`same total in list, editor, room editor and PDF: ${name}`, { skip }, async t => {
    const stored = priced(raw); // what is saved and shown by archive rows and home
    const editor = totals(raw);
    assert.equal(stored.totalCost, editor.totalCost);
    assert.equal(requiresPricingReview(stored), false);
    if (raw.rooms) {
      const roomSum = raw.rooms.reduce((sum, r) => sum + roomRows(r).totalCents, 0);
      assert.equal(fromCents(roomSum), editor.subtotal);
      for (const r of raw.rooms) assert.equal(roomRows(r).totalCents, roomTotals(r).totalCents);
    }
    const pdf = await renderPdf({ quote: stored, client: { name: 'Cliente' }, settings: { name: 'Ditta' }, options: { hideFooter: true } });
    t.after(pdf.dispose);
    assert.ok(normalize(pdf.text).includes(`Totale netto ${money(stored.totalCost)}`), pdf.text);
  });
}

test('1,25 h at 40 €/h is 50 €; zero stays zero; absent quantity defaults to 1', () => {
  assert.equal(workLine({ name: 'a', price: 40, qty: 1.25, billing: 'per_hour' }).amountCents, 5000);
  assert.equal(workLine({ name: 'a', price: 40, qty: 0, billing: 'per_hour' }).amountCents, 0);
  assert.equal(workLine({ name: 'a', price: 40, billing: 'per_hour' }).amountCents, 4000);
  const extra = (quantity) => roomTotals({ ...room([{ id: 'h', kind: 'custom', name: 'Ore', type: 'per_hour', price: 40, quantity }]), paintCostPerSqm: 0 });
  assert.equal(extra(1.25).extrasCents, 5000);
  assert.equal(extra(0).extrasCents, 0);
  assert.equal(extra(undefined).extrasCents, 4000);
});

test('cent-safe arithmetic: one rounding per line, integer sums', () => {
  assert.equal(cents(1.005), 101);
  assert.equal(cents(0.1 + 0.2), 30);
  assert.equal(cents(-2.675), -268);
  assert.equal(sumMoney([0.1, 0.2, 0.3]), 0.6);
  assert.equal(sumMoney([Number.NaN, 1.1, Infinity]), 1.1);
  assert.equal(rowsCents([{ amountCents: 5 }, { amountCents: 7 }]), 12);
  assert.equal(workLine({ name: 'a', price: 0.333, qty: 3, billing: 'fixed' }).amountCents, 100);
});

test('monetary validation: no NaN, negatives or discounts above the subtotal', () => {
  const bad = { name: 'a', price: Number.NaN, qty: Number.NaN, billing: 'fixed' };
  assert.equal(workLine(bad).amountCents, 0);
  assert.ok(Number.isFinite(totals({ ...quotes.GENERICA, workItems: [bad] }).totalCost));
  assert.match(extraIssue({ id: 'x', name: 'Sconto', type: 'fixed', price: -5 }) ?? '', /negativo/);
  assert.match(extraIssue({ id: 'x', name: 'Ore', type: 'per_hour', price: 10, quantity: -1 }) ?? '', /ore/);
  assert.equal(extraIssue({ id: 'x', name: 'Ore', type: 'per_hour', price: 10, quantity: 1.25 }), null);
  assert.match(discountError({ ...quotes.GENERICA, discount: -1 }) ?? '', /negativo/);
  assert.match(discountError({ ...quotes.GENERICA, discount: 1e6 }) ?? '', /subtotale/);
  assert.equal(discountError({ ...quotes.GENERICA, discount: totals({ ...quotes.GENERICA, discount: 0 }).subtotal }), null);
  assert.ok(discountError({ ...quotes.GENERICA, discount: Number.NaN }));
});

test('a negative fallback paint price blocks finalisation', () => {
  const room = { id: 'r', name: 'Sintetica', dimensions: { length: 4, width: 3, height: 2.7 }, extras: [{ id: 'p', name: PAINTING_NAME, kind: 'painting', type: 'per_sqm', price: -5 }] };
  assert.ok(roomRows(room).issues.some(issue => /negativo/.test(issue)));
});
