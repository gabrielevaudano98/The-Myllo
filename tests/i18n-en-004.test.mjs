// 0.0.4 (#67 ridotta): English PDF and customer page. Only labels are translated; Italian text is unchanged.
// Synthetic data only. Snapshots of EN totals and labels for one synthetic quote in each VAT mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuoteView, formatDay } from '../src/public/document.ts';
import { pricingLabels, pricingTotals, FORFETTARIO_DEFAULT_NOTE } from '../src/domain/pricing.ts';
import { quotePricing } from '../src/domain/quote.ts';
import { PRICING_LABELS, pricingLabel } from '../src/i18n/pricingLabels.ts';
import { translateLabel } from '../src/i18n/pdf.ts';
import { label } from '../src/public/i18n.ts';

const base = {
  status: 'ok', lang: 'en',
  company: { name: 'Synthetic Studio', address: 'Via Esempio 1', city: 'Torino', vat: '00000000000', cf: '00000000000', phone: '+39 000 0000000', email: 'studio@example.invalid' },
  client: { name: 'Synthetic Client' },
  quote: {
    type: 'INTERNI', date: '2026-12-01', subject: 'Synthetic painting', discount: 0,
    rooms: [{ id: 'r1', name: 'Room A', surfaceType: 'PARETI', priceMode: 'unified', paintType: 'Synthetic paint', paintCostPerSqm: 10,
      areaWalls: 40, areaCeiling: 0, totalArea: 40, dimensions: { length: 4, width: 6, height: 2 },
      extras: [{ id: 'p', name: 'Painting', kind: 'painting', price: 10, type: 'per_sqm' }, { id: 'e', name: 'Filler', price: 150, type: 'fixed', quantity: 1 },
        { id: 'o', name: 'Decorative stucco', price: 300, type: 'fixed', quantity: 1, optional: true }] }],
    pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 }, validityDays: 30 },
  },
  revision: { no: 1, printedRef: '45', sentAt: '2026-12-01T10:00:00Z', validUntil: '2027-01-15' },
  totals: { subtotal: 55000, discount: 0, net: 55000, vat: 5500, gross: 60500 },
  state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-15T23:00:00Z',
};

// Words that must not appear in an English label (Italian labels of the app).
const ITALIAN_LEAK = /\b(IVA|Imponibile|Totale|Acconto|Saldo|Valido|Voci|Luogo|Pareti|Soffitto|Lavorazione|Sconto|Subtotale|Arrotondamento|forfettario|Importi|mq|Pagina|Preventivo|Ditta)\b/;

test('EN pricing labels: IVA, imponibile, acconto, saldo, voci facoltative, luogo dei lavori', () => {
  assert.equal(pricingLabel('en', 'VAT_RATE', { rate: '10' }), 'VAT 10%');
  assert.equal(pricingLabel('en', 'TAXABLE'), 'Taxable amount');
  assert.equal(pricingLabel('en', 'DEPOSIT_PCT', { pct: '30' }), 'Deposit on acceptance (30%)');
  assert.equal(pricingLabel('en', 'BALANCE'), 'Balance on completion');
  assert.equal(pricingLabel('en', 'VALID_UNTIL'), 'Valid until');
  assert.equal(pricingLabel('en', 'OPTIONAL_ITEMS'), 'Optional items');
  assert.equal(translateLabel('en', 'WORK_SITE'), 'Work site');
  // SUBTOTAL is the pre-discount subtotal of 0.0.3 documents: kept as 'Subtotal' so their English PDF stays byte-identical.
  assert.equal(translateLabel('en', 'SUBTOTAL'), 'Subtotal');
  assert.equal(translateLabel('en', 'TAXABLE'), 'Taxable amount');
  assert.equal(translateLabel('en', 'PREVENTIVO'), 'Quote');
  assert.equal(translateLabel('en', 'PAGE_OF', { page: '2', total: '3' }), 'Page 2 of 3');
  assert.equal(translateLabel('en', 'VAT'), 'VAT');
  assert.equal(translateLabel('en', 'FISCAL_CODE'), 'Tax code');
});

test('EN forfettario: short label in English, the configured legal note stays as written', () => {
  assert.equal(pricingLabel('en', 'VAT_FORFETTARIO_SHORT'), 'VAT-exempt flat-rate scheme');
  assert.equal(FORFETTARIO_DEFAULT_NOTE.startsWith('Operazione senza applicazione'), true);
  const quote = { ...base, quote: { ...base.quote, pricing: { vat: { mode: 'forfettario' } } } };
  const view = buildQuoteView(quote);
  assert.equal(view.vatNote, FORFETTARIO_DEFAULT_NOTE);
  assert.equal(view.headline.label, 'Total');
});

test('EN totals snapshot, VAT 10% with deposit, balance, optional item and validity', () => {
  const view = buildQuoteView(base);
  assert.equal(view.lang, 'en');
  assert.equal(view.headline.label, 'Total incl. VAT');
  assert.match(view.headline.amount, /605\.00/);
  assert.deepEqual(view.totals.map(t => t.label), ['Subtotal', 'Taxable amount', 'VAT 10%', 'Total incl. VAT']);
  assert.deepEqual(view.totals.map(t => t.amount), ['€550.00', '€550.00', '€55.00', '€605.00']);
  assert.equal(view.vatNote, undefined);
  assert.deepEqual(view.payment.map(p => p.label), ['Deposit on acceptance (30%)', 'Balance on completion']);
  assert.deepEqual(view.payment.map(p => p.amount), ['€181.50', '€423.50']);
  assert.equal(view.validUntil, '15 January 2027');
  assert.equal(view.optional.length, 1);
  assert.match(view.optional[0].name, /Room A · Decorative stucco/);
  assert.match(view.sections[0].rows[0].quantity, /^40 sqm × /);
  for (const text of [view.headline.label, ...view.totals.map(t => t.label), ...view.payment.map(p => p.label), view.validUntil ?? '']) {
    assert.doesNotMatch(text, ITALIAN_LEAK, text);
  }
});

test('EN labels for VAT excluded and flat-rate, PDF pricing labels by mode', () => {
  const excluded = pricingLabels(quotePricing({ ...base.quote, pricing: { vat: { mode: 'esclusa' } } }), 'en', { vat: { mode: 'esclusa' } });
  assert.deepEqual(excluded, { total: 'Net total', vat: null, vatNote: 'Amounts exclude VAT', vatShort: 'VAT excluded' });
  const rate = pricingLabels(quotePricing(base.quote), 'en', base.quote.pricing);
  assert.deepEqual(rate, { total: 'Total incl. VAT', vat: 'VAT 10%', vatNote: null, vatShort: 'VAT 10% included' });
  const flat = pricingLabels(quotePricing({ ...base.quote, pricing: { vat: { mode: 'forfettario' } } }), 'en', { vat: { mode: 'forfettario' } });
  assert.equal(flat.vatShort, 'VAT-exempt flat-rate scheme');
});

test('EN and IT: every label key has an English value, and Italian values are untouched', () => {
  for (const [key, italian] of Object.entries(PRICING_LABELS.it)) {
    assert.ok(PRICING_LABELS.en[key], `missing EN ${key}`);
    if (key.startsWith('UOM_')) continue;
    assert.notEqual(PRICING_LABELS.en[key], italian, `${key} still Italian`);
  }
  assert.equal(pricingLabel('it', 'VAT_FORFETTARIO_SHORT'), 'Senza IVA (regime forfettario)');
  assert.equal(translateLabel('it', 'SUBTOTAL'), 'Totale imponibile');
  assert.equal(pricingLabel('it', 'TAXABLE'), 'Imponibile');
  assert.equal(pricingLabel('it', 'VALID_UNTIL'), 'Valido fino al');
  assert.equal(label('it', 'validUntil'), 'Valido fino al');
  assert.equal(label('it', 'optional'), 'Voci facoltative');
});

test('EN customer page: fiscal line and units in English, Italian unchanged', () => {
  const view = buildQuoteView(base);
  assert.deepEqual(view.company.lines, ['Via Esempio 1', 'Torino', 'VAT no. 00000000000']);
  const withTaxCode = buildQuoteView({ ...base, company: { ...base.company, cf: 'SYNTHCF0000000' } });
  assert.deepEqual(withTaxCode.company.lines, ['Via Esempio 1', 'Torino', 'VAT no. 00000000000 · Tax code SYNTHCF0000000']);
  const sqm = buildQuoteView({ ...base, quote: { ...base.quote, type: 'GENERICA', workItems: [{ id: 'w', name: 'Painting', price: 50, billing: 'per_sqm', qty: 2 }] } });
  assert.match(sqm.sections[0].rows[0].quantity, /^2 sqm × /);
  assert.equal(sqm.sections[0].rows[0].name, 'Painting');
  const it = buildQuoteView({ ...base, lang: 'it' });
  assert.deepEqual(it.company.lines, ['Via Esempio 1', 'Torino', 'P. IVA 00000000000']);
  assert.equal(formatDay('2027-01-15', 'en'), '15 January 2027');
  assert.equal(label('en', 'validUntil'), 'Valid until');
});
