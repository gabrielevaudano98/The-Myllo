// #46: the PDF must show exactly the totals and lines the editor shows. Both read the shared
// domain (src/domain/quote.ts, roomLines.ts, format.ts); this test reads the generated PDF text
// back and compares it with those functions, including fractional hours (1,25 h).
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { totals, workLine } from '../src/domain/quote.ts';
import { roomRows } from '../src/domain/roomLines.ts';
import { formatMoney, formatNumber } from '../src/domain/format.ts';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const money = value => formatMoney(value, 'it-IT').replace(/[\u00a0\u202f]/g, ' ');
const qty = value => formatNumber(value, 'it-IT');
const client = { name: 'Cliente Sintetico' };
const settings = { name: 'Ditta Sintetica' };

const room = (id, extras, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'split', paintType: 'Idropittura', ceilingPaintType: 'Traspirante',
  paintCostPerSqm: 8.4, ceilingPaintCost: 6.15, dimensions: { length: 0, width: 0, height: 0 },
  areaWalls: 31.37, areaCeiling: 12.6, totalArea: 43.97, extras, roomTotalCost: 0, ...patch,
});

const scenarios = {
  'generic quote with 1,25 h and a discount': {
    id: 'g', quoteNumber: 'T-125', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 7.35,
    workItems: [
      { name: 'Ore di stuccatura', title: 'Riparazione crepe', price: 32.5, qty: 1.25, billing: 'per_hour' },
      { name: 'Rasatura', price: 11.35, qty: 17.4, billing: 'per_sqm' },
      { name: 'Pulizia finale', price: 90, qty: 1, billing: 'fixed' },
      { name: 'Ore aggiuntive', price: 28.75, qty: 0.25, billing: 'per_hour' },
    ],
  },
  'interior quote with split painting, hours and pieces': {
    id: 'i', quoteNumber: 'T-126', date: '20/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0,
    rooms: [
      room('A', [
        { id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 },
        { id: 'h', kind: 'custom', name: 'Stuccatura', type: 'per_hour', price: 30, quantity: 1.25 },
      ]),
      room('B', [
        { id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 },
        { id: 'c', kind: 'custom', name: 'Smontaggio lampadari', type: 'fixed', price: 45.5, quantity: 3 },
      ], { priceMode: 'unified' }),
    ],
  },
};

for (const [name, quote] of Object.entries(scenarios)) {
  test(`PDF totals and rows equal the editor domain: ${name}`, { skip }, async t => {
    const pdf = await renderPdf({ quote, client, settings, options: { hideFooter: true } });
    t.after(pdf.dispose);
    const text = normalize(pdf.text);
    const expected = totals(quote);

    // Headline total (masthead) and the totals block both show the editor total.
    assert.ok(text.includes(`Totale netto ${money(expected.totalCost)}`), text);
    assert.equal(text.split(money(expected.totalCost)).length - 1 >= 2, true, 'total shown in masthead and totals block');
    assert.ok(text.includes(`Totale imponibile ${money(expected.subtotal)}`), 'subtotal');
    if (expected.discount > 0) assert.ok(text.includes(`Sconto − ${money(expected.discount)}`), 'discount');
    else assert.ok(!/Sconto/.test(text), 'no discount row without a discount');

    // Every row: quantity, unit, unit price and amount from the shared line functions.
    const lines = quote.type === 'INTERNI'
      ? quote.rooms.flatMap(r => roomRows(r).rows)
      : quote.workItems.map(item => ({ ...workLine(item), unit: item.billing === 'per_sqm' ? 'mq' : item.billing === 'per_hour' ? 'h' : 'un' }));
    const symbol = unit => unit === 'mq' ? 'm²' : unit;
    let sum = 0;
    for (const line of lines) {
      const unit = symbol(line.unit ?? (line.billing === 'per_sqm' ? 'mq' : line.billing === 'per_hour' ? 'h' : 'un'));
      const row = `${qty(line.qty)} ${unit} ${money(line.price)} ${money(line.amountCents / 100)}`;
      assert.ok(text.includes(row), `row "${row}" missing in:\n${text}`);
      sum += line.amountCents;
    }
    assert.equal(sum / 100, expected.subtotal, 'rows add up to the subtotal');
    if (quote.type === 'INTERNI') {
      for (const r of quote.rooms) assert.ok(text.includes(`${r.name} ${money(roomRows(r).totalCents / 100)}`), `room subtotal ${r.name}`);
    }
  });
}

test('1,25 h is printed as 1,25 h and priced 1,25 × rate, never rounded to whole hours', { skip }, async t => {
  const quote = { id: 'h', quoteNumber: 'T-127', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0,
    workItems: [{ name: 'Manodopera', price: 40, qty: 1.25, billing: 'per_hour' }] };
  const pdf = await renderPdf({ quote, client, settings, options: { hideFooter: true } });
  t.after(pdf.dispose);
  const text = normalize(pdf.text);
  assert.ok(text.includes('Manodopera 1,25 h 40,00 € 50,00 €'), text);
  assert.ok(text.includes('Totale netto 50,00 €'));
  assert.equal(totals(quote).totalCost, 50);
});

test('VAT: amounts are marked net of VAT unless the conditions already say how VAT applies', { skip }, async t => {
  const quote = { id: 'v', quoteNumber: 'T-128', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0,
    workItems: [{ name: 'Rasatura', price: 10, qty: 2, billing: 'per_sqm' }] };
  const plain = await renderPdf({ quote, client, settings, options: { hideFooter: true } });
  t.after(plain.dispose);
  assert.match(normalize(plain.text), /Totale netto 20,00 € Importi IVA esclusa/);
  const stated = await renderPdf({ quote, client, settings: { ...settings, disclaimer: 'Prezzi IVA 22% inclusa.' }, options: { hideFooter: true } });
  t.after(stated.dispose);
  assert.doesNotMatch(normalize(stated.text), /Importi IVA esclusa/);
  const english = await renderPdf({ quote: { ...quote, pdfLanguage: 'en' }, client, settings, options: { hideFooter: true } });
  t.after(english.dispose);
  assert.match(normalize(english.text), /Amounts exclude VAT/);
});
