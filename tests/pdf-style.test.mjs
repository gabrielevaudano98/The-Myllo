// «Aspetto del PDF»: safe values, readable colours, same content and legal parts in every style, and a
// preview recorded from the real generator. Synthetic data only.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { DEFAULT_PDF_STYLE, contrast, hexToRgb, normalizePdfStyle, PDF_COLORS, PDF_FONTS, PDF_TEMPLATES, pdfPalette, templatePreset, withTemplate } from '../src/domain/pdfStyle.ts';
import { applyEdits, pruneEdits } from '../src/domain/settingsDraft.ts';
import { companySnapshot } from '../src/domain/revisionSnapshot.ts';
import { disposePdfHarness, generateRaw, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { pdfFingerprint } from './helpers/pdfFingerprint.mjs';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const settings = { name: 'Bottega Sintetica di Prova e Figli', address: 'Via Esempio 2', city: 'Roma', vat: '00000000000', email: 'info@example.test', phone: '+39 000 0000000',
  website: '', disclaimer: 'Condizioni sintetiche.', logo: { dataUrl: PNG, width: 400, height: 160, mime: 'image/png' } };
const client = { name: 'Cliente Sintetico', address: 'Via di Prova 1', zip: '00100', city: 'Roma' };
const quote = { id: 'style', quoteNumber: 'S-1', date: '23/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0, subject: 'Prova', clientKind: 'consumer',
  workItems: Array.from({ length: 40 }, (_, i) => ({ id: `w${i}`, name: `Voce ${i + 1}`, title: '', price: 10, qty: 2, billing: 'fixed' })), pricing: { vat: { mode: 'rate', ratePct: 10 } } };

test('any stored value becomes a complete safe style', () => {
  for (const bad of [undefined, null, 'x', [], {}, { template: 'altro', color: 'red', font: 3, logoSize: 'xl' }, { color: '#fff' }, { color: '#12345g' }, { color: 'url(x)' }]) {
    assert.deepEqual(normalizePdfStyle(bad), DEFAULT_PDF_STYLE);
  }
  assert.deepEqual(normalizePdfStyle({ template: 'fascia', color: '#ABCDEF', extra: 1 }), { ...DEFAULT_PDF_STYLE, template: 'fascia', color: '#abcdef' });
});

test('a template brings its colour and lettering; what was chosen by hand stays', () => {
  assert.equal(new Set(PDF_TEMPLATES.map(t => t.label)).size, PDF_TEMPLATES.length);
  assert.deepEqual(templatePreset(DEFAULT_PDF_STYLE), DEFAULT_PDF_STYLE);
  for (const { value, color, font } of PDF_TEMPLATES) {
    const preset = templatePreset({ ...DEFAULT_PDF_STYLE, logoSize: 'l' }, value);
    assert.deepEqual(preset, { template: value, color, font, logoSize: 'l' });
    assert.deepEqual(normalizePdfStyle(preset), preset);
    assert.ok(PDF_COLORS.some(c => c.value === color), `${value}: colour among the swatches`);
    // Trying every template and coming back changes nothing.
    assert.deepEqual(withTemplate(withTemplate(DEFAULT_PDF_STYLE, value), 'classico'), DEFAULT_PDF_STYLE);
    assert.deepEqual(withTemplate({ ...DEFAULT_PDF_STYLE, color: '#a3302b' }, value), { template: value, color: '#a3302b', font, logoSize: 'm' });
  }
});

test('long translated titles stay inside the page in every template', { skip }, async () => {
  for (const { value } of PDF_TEMPLATES) {
    const pdf = await renderPdf({ quote: { ...quote, pdfLanguage: 'de' }, client, settings: { ...settings, pdfStyle: templatePreset(DEFAULT_PDF_STYLE, value) } });
    try { for (const word of pdf.words[0]) assert.ok(word.xMin >= 40 && word.xMax <= 556, `${value}: ${word.text} outside`); } finally { await pdf.dispose(); }
  }
});

test('every colour, also the lightest, stays readable as text and as background', () => {
  const colors = [...PDF_COLORS.map(c => c.value), '#ffffff', '#000000', '#ffff00', '#808080', '#767676', '#777777', '#ff0000', '#00ff00', '#8a8a8a'];
  for (const color of colors) {
    const p = pdfPalette({ ...DEFAULT_PDF_STYLE, color });
    assert.ok(contrast(p.petrol, p.ivory) >= 4.5 && contrast(p.petrol, hexToRgb('#ffffff')) >= 4.5, `accent ${color}`);
    assert.ok(contrast(p.onFill, p.fill) >= 4.5, `fill ${color}`);
    assert.ok(contrast(p.onFillMuted, p.fill) >= 4.5, `muted on fill ${color}`);
    assert.ok(contrast(p.muted, p.ivory) >= 4.5, `muted on tint ${color}`);
  }
});

test('settings: the style is compared by content and travels in the revision snapshot', () => {
  const style = { ...DEFAULT_PDF_STYLE, template: 'fascia' };
  assert.deepEqual(pruneEdits({}, { pdfStyle: { ...DEFAULT_PDF_STYLE } }), {});
  assert.deepEqual(pruneEdits({ pdfStyle: style }, { pdfStyle: { ...style } }), {});
  assert.deepEqual(applyEdits({ name: 'A', savedModules: [] }, { pdfStyle: style }), { name: 'A', savedModules: [], pdfStyle: style });
  assert.deepEqual(companySnapshot({ ...settings, pdfStyle: style }).pdfStyle, style);
});

test('the default style is the document without a style, byte for byte', async () => {
  const input = { quote, client, settings };
  assert.equal(await pdfFingerprint({ ...input, settings: { ...settings, pdfStyle: { ...DEFAULT_PDF_STYLE } } }), await pdfFingerprint(input));
});

test('every style prints the same texts, legal parts included, inside the page', { skip, timeout: 180_000 }, async t => {
  // «Riepilogo» only titles the totals when they open a page: it depends on where the page ends, not on the style.
  const words = pdf => normalize(pdf.text).split(' ').filter(word => !/^\d+$/.test(word) && word !== 'Riepilogo').sort();
  const base = await renderPdf({ quote, client, settings });
  t.after(base.dispose);
  const unique = [...new Set(words(base))];
  for (const { value: template } of PDF_TEMPLATES) for (const { value: font } of PDF_FONTS) {
    const pdf = await renderPdf({ quote, client, settings: { ...settings, pdfStyle: { template, font, color: '#e0a526', logoSize: 'l' } } });
    t.after(pdf.dispose);
    const name = `${template}/${font}`;
    const text = normalize(pdf.text);
    assert.deepEqual([...new Set(words(pdf))], unique, name);
    for (const legal of ['diritto di recesso', 'Accettazione', 'Firma del cliente', 'tratta i tuoi dati', 'Condizioni sintetiche.', 'Voce 40', '880,00']) assert.ok(text.includes(legal), `${name}: ${legal}`);
    for (const word of pdf.words.flat()) assert.ok(word.xMin >= 40 && word.xMax <= 556 && word.yMin >= 0 && word.yMax <= 842, `${name}: ${word.text} outside`);
  }
});

test('an unreadable logo never blocks a styled document', async () => {
  const { doc } = await generateRaw({ quote, client, settings: { ...settings, logo: { dataUrl: 'data:image/png;base64,AAAA', width: 1, height: 1, mime: 'image/png' }, pdfStyle: { template: 'fascia' } } });
  assert.ok(doc.getNumberOfPages() >= 2);
});

test('in the band an unreadable logo leaves no empty plate', { skip }, async () => {
  const unreadable = { dataUrl: 'data:image/png;base64,AAAA', width: 400, height: 160, mime: 'image/png' };
  const words = async logo => (await renderPdf({ quote, client, settings: { ...settings, logo, pdfStyle: { template: 'fascia' } } })).words;
  assert.deepEqual(await words(unreadable), await words(undefined));
});
