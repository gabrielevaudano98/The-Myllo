// #46 golden documents: 1, 5 and 20 page quotes in Italian and other languages. Checks the
// structure every page must keep (running header, page x of y, repeated table header),
// that no HTML or internal markers leak into the text and that totals close the document.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { totals } from '../src/domain/quote.ts';
import { formatMoney } from '../src/domain/format.ts';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const client = { name: 'Cliente Sintetico', address: 'Via di Prova 1', zip: '00100', city: 'Roma', taxId: 'IT00000000000' };
const settings = {
  name: 'Bottega Sintetica', address: 'Via Esempio 2', city: 'Roma', vat: '00000000000', email: 'info@example.test',
  phone: '+39 000 0000000', website: 'https://example.test', disclaimer: '<p>Condizioni <strong>sintetiche</strong> di prova.</p>',
  bankInfo: 'IBAN IT00 X000 0000 0000 0000 0000 000',
};
const items = count => Array.from({ length: count }, (_, i) => ({
  name: `Voce ${i + 1}`, title: i % 2 ? 'Dettaglio della voce' : '', price: 10 + (i % 7), qty: i % 4 ? 1 : 1.25, billing: i % 3 ? 'fixed' : 'per_hour',
}));
const quote = (count, patch = {}) => ({
  id: 'golden', quoteNumber: 'G-46', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 5,
  subject: 'Preventivo di prova', notes: 'Nota <b>sintetica</b>\nseconda riga',
  customModules: [{ title: 'Modulo', content: '<ul><li>Primo punto</li><li>Secondo punto</li></ul><p>Testo &amp; simboli</p>' }],
  workItems: items(count), ...patch,
});
const LABELS = {
  it: { page: 'Pagina', total: 'Totale netto', head: 'Descrizione', title: 'Preventivo' },
  en: { page: 'Page', total: 'Net total', head: 'Description', title: 'Quote' },
  de: { page: 'Seite', total: 'Nettobetrag', head: 'Beschreibung', title: 'Angebot' },
  pl: { page: 'Strona', total: 'Suma netto', head: 'Opis', title: 'Oferta' },
};
const money = (value, locale) => formatMoney(value, locale).replace(/[\u00a0\u202f]/g, ' ');

for (const [rows, minPages, maxPages] of [[4, 1, 1], [80, 4, 6], [360, 18, 22]]) {
  for (const lang of rows === 80 ? ['it', 'en', 'de', 'pl'] : ['it']) {
    test(`golden ${rows} rows (${minPages}-${maxPages} pages), ${lang}`, { skip, timeout: 120_000 }, async t => {
      // The one-page golden is a short quote; longer ones carry modules, notes and terms.
      const doc = quote(rows, rows < 10 ? { pdfLanguage: lang, customModules: [], notes: '' } : { pdfLanguage: lang });
      // Translation is unavailable in tests: blocks fall back to the original text and stay readable.
      const pdf = await renderPdf({ quote: doc, client, settings });
      t.after(pdf.dispose);
      const label = LABELS[lang];
      assert.ok(pdf.pageCount >= minPages && pdf.pageCount <= maxPages, `pages ${pdf.pageCount}`);
      const all = normalize(pdf.text);
      for (const leak of ['<p>', '</', '<b>', '<li>', '&amp;', '&lt;', 'undefined', 'NaN', '[object', 'null']) assert.ok(!all.includes(leak), `leak ${leak}`);
      assert.ok(all.includes(`${label.title} G-46`), 'reference');
      pdf.pages.forEach((text, i) => {
        assert.ok(new RegExp(`${label.page} ${i + 1} (di|of|von|z) ${pdf.pageCount}`).test(text), `page marker ${i + 1}`);
        if (i > 0) assert.match(text, /Bottega Sintetica/, `running header ${i + 1}`);
        if (/Voce \d+/.test(text)) assert.ok(text.includes(label.head), `table header on page ${i + 1}`);
      });
      // Every row is printed once, the last one included.
      assert.ok(all.includes(`Voce ${rows} `), 'last row');
      const locale = { it: 'it-IT', en: 'en', de: 'de', pl: 'pl' }[lang];
      const expected = money(totals(doc).totalCost, locale);
      assert.ok(pdf.pages[0].includes(expected), 'headline total on page 1');
      assert.ok(normalize(pdf.pages.slice(-2).join(' ')).includes(`${label.total} ${expected}`), 'totals near the end');
      assert.ok(pdf.fonts.some(f => /WorkSans/.test(f)));
    });
  }
}

test('missing company profile and client data never print empty labels', { skip }, async t => {
  const pdf = await renderPdf({ quote: quote(2, { subject: '', notes: '', customModules: [], discount: 0 }), client: { name: 'Solo Nome' }, settings: {} });
  t.after(pdf.dispose);
  const text = normalize(pdf.text);
  assert.ok(text.includes('Solo Nome'));
  for (const empty of ['P.IVA ·', 'C.F./P.IVA  ', 'Oggetto', 'Pagamento', 'Condizioni', 'Sconto']) assert.ok(!text.includes(empty), empty);
  assert.match(text, /Pagina 1 di 1/);
});

// #59: 0.0.3 documents (no `pricing`, no optional rows, no new units) produce the same PDF bytes
// as the 0.0.3 renderer (creation date and file id aside). Fingerprints were captured before the
// pricing model with tests/helpers/capturePdfGolden.mjs and must never be re-captured to pass.
import { readFileSync } from 'node:fs';
import { GOLDEN_003 } from './fixtures/pdf-golden-003.mjs';
import { pdfFingerprint } from './helpers/pdfFingerprint.mjs';
import { requiredQuoteSchemaVersion } from '../src/services/contracts/records.ts';

const golden003 = JSON.parse(readFileSync(new URL('./fixtures/pdf-golden-003.json', import.meta.url), 'utf8'));
for (const [name, fixture] of Object.entries(GOLDEN_003)) {
  test(`0.0.3 document renders byte-identical: ${name}`, { timeout: 120_000 }, async () => {
    assert.equal(fixture.quote.pricing, undefined);
    assert.equal(requiredQuoteSchemaVersion(fixture.quote), 1, 'a 0.0.3 document stays schema 1');
    assert.equal(await pdfFingerprint(fixture), golden003[name]);
  });
}
