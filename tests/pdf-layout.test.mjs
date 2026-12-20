import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, PAGE, popplerAvailable, rasterAvailable, rasterize, renderPdf } from './helpers/pdfContent.mjs';
import { readFile } from 'node:fs/promises';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const client = { name: 'Cliente Sintetico Srl', address: 'Via di Prova 1', city: 'Roma' };
const settings = { name: 'Bottega Fresco', email: 'info@example.test', website: 'https://example.test', footnote: 'Termine verificabile' };
const longName = n => `Voce ${n} ` + 'x'.repeat(100);
const items = count => Array.from({ length: count }, (_, i) => ({
  name: i === count - 1 ? 'ULTIMA-VOCE' : longName(i + 1), title: 'Dettaglio', price: 10, qty: 1, billing: 'fixed',
}));
const quote = patch => ({ id: 'q', quoteNumber: 'T-83', date: '19/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0, workItems: items(40), ...patch });

for (const hideFooter of [false, true]) {
  test(`A4 layout with 100-char names, 40 rows and long caption (footer banner ${hideFooter ? 'off' : 'on'})`, { skip }, async t => {
    const caption = Array.from({ length: 12 }, (_, i) => `Riga didascalia ${i + 1} ` + 'testo '.repeat(10)).join('\n');
    const pdf = await renderPdf({
      quote: quote({ notes: caption, customModules: [{ title: 'Modulo', content: '<p>' + 'Descrizione estesa. '.repeat(120) + 'FINE-MODULO</p>' }] }),
      client, settings, options: { hideFooter },
    });
    t.after(pdf.dispose);
    assert.ok(pdf.pageCount >= 3);
    const footerLimit = hideFooter ? PAGE.footerTopHidden : PAGE.footerTop;
    pdf.pages.forEach((text, i) => assert.ok(text.trim().length > 40, `page ${i + 1} is empty`));
    // table header repeated on every page that holds table rows
    pdf.pages.forEach((text, i) => {
      if (/Voce \d+ x/.test(text)) assert.match(text, /DESCRIZIONE|Descrizione/i, `page ${i + 1} lacks repeated table header`);
    });
    assert.match(normalize(pdf.text), /ULTIMA-VOCE/);
    assert.match(normalize(pdf.text), /FINE-MODULO/);
    assert.match(normalize(pdf.text), /Riga didascalia 12/);
    for (const page of pdf.words) for (const w of page) {
      assert.ok(w.xMin >= 0 && w.xMax <= PAGE.width + .5, `overflow x: ${w.text}`);
      const isFooter = w.yMin >= footerLimit;
      if (!isFooter) assert.ok(w.yMax <= footerLimit + 1, `p${w.page} content crosses footer: ${w.text} y=${w.yMax}`);
    }
    // no word overlaps another on the same page (same line, intersecting boxes)
    for (const page of pdf.words) {
      const sorted = [...page].sort((a, b) => a.yMin - b.yMin || a.xMin - b.xMin);
      for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i], b = sorted[j];
        if (b.yMin >= a.yMax - 1) break;
        const overlapX = Math.min(a.xMax, b.xMax) - Math.max(a.xMin, b.xMin);
        const overlapY = Math.min(a.yMax, b.yMax) - Math.max(a.yMin, b.yMin);
        assert.ok(!(overlapX > 1 && overlapY > 2), `p${a.page} overlap: "${a.text}" / "${b.text}"`);
      }
    }
    // page number and quote reference on every page; company contacts in the footer only when enabled
    pdf.pages.forEach((text, i) => {
      assert.match(text, new RegExp(`Pagina ${i + 1} di ${pdf.pageCount}`), `page marker on page ${i + 1}`);
      assert.match(text, /Preventivo T-83/, `quote reference on page ${i + 1}`);
      const footerWords = pdf.words[i].filter(w => w.yMin >= footerLimit).map(w => w.text).join(' ');
      assert.equal(footerWords.includes('example.test'), !hideFooter, `footer contacts on page ${i + 1}`);
      if (i > 0) assert.match(text, /Bottega Fresco/, `running header on page ${i + 1}`);
    });
    // rows are never split across pages: each name's 100 x's sit on one page
    for (let n = 1; n <= 39; n++) {
      const where = pdf.pages.flatMap((text, i) => text.includes(`Voce ${n} `) ? [i] : []);
      assert.equal(where.length, 1, `row ${n} appears on pages ${where}`);
    }
    if (rasterAvailable) {
      const pngs = rasterize(pdf.file);
      assert.equal(pngs.length, pdf.pageCount);
      for (const png of pngs) assert.ok((await readFile(png)).length > 500);
    }
  });
}

test('section title is never stranded at the bottom of a page', { skip }, async t => {
  // Sweep the module length so the table heading lands at many vertical positions.
  for (let lines = 0; lines <= 40; lines += 3) {
    const pdf = await renderPdf({
      quote: quote({ workItems: items(6), customModules: [{ title: 'M', content: Array.from({ length: lines }, (_, i) => `<p>riga ${i}</p>`).join('') }] }),
      client, settings,
    });
    try {
      pdf.pages.forEach((text, i) => {
        const rest = text.split('\n').map(l => l.trim()).filter(Boolean);
        const at = rest.findIndex(l => /DETTAGLIO ECONOMICO/i.test(l));
        if (at >= 0) assert.ok(rest.slice(at + 1).some(l => /Voce \d+ x/i.test(l)), `heading orphaned on page ${i + 1} (lines=${lines})`);
      });
    } finally { await pdf.dispose(); }
  }
});

test('PDF content: client, rows, totals, fonts, no internal markers', { skip }, async t => {
  const pdf = await renderPdf({ quote: quote({ workItems: items(3), discount: 10 }), client, settings });
  t.after(pdf.dispose);
  const text = normalize(pdf.text);
  for (const needle of ['Cliente Sintetico Srl', 'Voce 1 ', 'ULTIMA-VOCE', 'Totale imponibile', '30,00 €', '20,00 €', 'Totale netto', 'Termine verificabile']) assert.ok(text.includes(needle), needle);
  for (const marker of ['undefined', 'NaN', '[object', 'null', '{{']) assert.ok(!text.includes(marker), `marker ${marker}`);
  assert.ok(pdf.fonts.some(f => /WorkSans/.test(f)), pdf.fonts.join());
});
