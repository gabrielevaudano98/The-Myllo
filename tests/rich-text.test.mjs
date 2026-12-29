// Formatted texts of a quote: words and formatting kept side by side, the place of the ready texts, what the PDF prints.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';
import { countImages, htmlToText, mapWords, noteFields, richNote, textToHtml, withoutImages } from '../src/domain/richText.ts';
import { canMoveInstance, instantiateTemplate, moveInstance, placeInstance, placeOf } from '../src/domain/modules.ts';
import { buildQuoteView } from '../src/public/document.ts';

after(disposePdfHarness);
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('words and formatting: a plain note stores no markup, a formatted one keeps both', () => {
  assert.deepEqual(noteFields('<p>Lavori in 6 giorni</p>'), { text: 'Lavori in 6 giorni', html: undefined });
  assert.deepEqual(noteFields('<p></p>'), { text: '', html: undefined });
  const rich = '<p>Lavori in <strong>6 giorni</strong></p><ol><li>Prima &amp; dopo</li><li>Fine</li></ol>';
  assert.deepEqual(noteFields(rich), { text: 'Lavori in 6 giorni\n1. Prima & dopo\n2. Fine', html: rich });
  assert.equal(htmlToText('<ul><li>Uno</li><li>Due</li></ul>'), '• Uno\n• Due');
  assert.equal(textToHtml('Prezzo < 10\n• Uno'), '<p>Prezzo &lt; 10</p><ul><li>Uno</li></ul>');
});

test('formatting that no longer says the same words is ignored', () => {
  const html = '<p><strong>Vecchio</strong></p>';
  assert.equal(richNote('Vecchio', html), html);
  assert.equal(richNote('Nuovo testo', html), '<p>Nuovo testo</p>');
  assert.equal(richNote('', html), '');
});

test('a translation never receives the bytes of an image', async () => {
  const seen = [];
  const html = `<p>Prima</p><img src="${PIXEL}"><p>Dopo</p>`;
  const out = await mapWords(html, async part => { seen.push(part); return part.toUpperCase(); });
  assert.deepEqual(seen, ['<p>Prima</p>', '<p>Dopo</p>']);
  assert.ok(out.includes(PIXEL));
  assert.equal(countImages(html, undefined, html), 2);
  assert.equal(withoutImages(html), '<p>Prima</p><p>Dopo</p>');
});

test('a text goes before the costs unless it is placed at the end, and moves inside its own list', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(id => ({ id, title: id, content: '' }));
  const ids = (items, place) => items.filter(item => placeOf(item) === place).map(item => item.id);
  assert.equal(placeOf(a), 'start');
  const placed = placeInstance([a, b, c], 'a', 'end');
  assert.deepEqual(ids(placed, 'start'), ['b', 'c']);
  assert.deepEqual(ids(placed, 'end'), ['a']);
  assert.equal(canMoveInstance(placed, 'a', 'up'), false);
  assert.equal(canMoveInstance(placed, 'a', 'down'), false);
  assert.deepEqual(ids(moveInstance(placed, 'c', 'up'), 'start'), ['c', 'b']);
  assert.equal('place' in placeInstance(placed, 'a', 'start').find(item => item.id === 'a'), false, 'the usual place writes nothing');
  assert.equal(placeOf(instantiateTemplate({ id: 't', title: 'T', content: '', place: 'end' }, 'x')), 'end');
});

const quote = {
  id: 'g', quoteNumber: 'T-1', date: '20/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0,
  rooms: [{ id: 'r', name: 'Cucina', surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Boero Superlativa', paintCostPerSqm: 10,
    dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 10, areaCeiling: 0, totalArea: 10, roomTotalCost: 0,
    extras: [{ id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 10 }],
    clientNotes: 'Parete salvia', clientNotesHtml: '<p>Parete <strong>salvia</strong></p>', clientNotesReviewed: true,
    internalNotes: 'Chiavi dal portiere', internalNotesHtml: '<p><strong>Chiavi</strong> dal portiere</p>' }],
  customModules: [
    { id: '1', title: 'Garanzia in fondo', content: `<p>Dura <mark>due anni</mark>, vedi <a href="https://example.com/x">il sito</a></p><img src="${PIXEL}" alt="" data-size="small">`, place: 'end' },
    { id: '2', title: 'Preparazione iniziale', content: '<p>Protezione arredi</p>' },
  ],
  notes: 'Grazie a tutti', notesHtml: '<p>Grazie <strong>a tutti</strong></p>',
};

test('PDF: start texts, costs, end texts, final notes; the internal note never', { skip: popplerAvailable ? false : 'pdftotext unavailable' }, async t => {
  const pdf = await renderPdf({ quote, client: { name: 'Cliente Sintetico' }, settings: { name: 'Ditta Sintetica' }, options: { hideFooter: true } });
  t.after(pdf.dispose);
  const text = normalize(pdf.text);
  const at = ['Preparazione iniziale', 'Tinteggiatura', 'Garanzia in fondo', 'Grazie a tutti'].map(words => text.toLowerCase().indexOf(words.toLowerCase()));
  assert.ok(at.every(index => index >= 0), text);
  assert.deepEqual(at, [...at].sort((x, y) => x - y), text);
  assert.match(text, /due anni/);
  assert.match(text, /Parete salvia/);
  assert.doesNotMatch(text, /portiere|<strong>|data:image/);
});

test('customer page: the place travels with the text, the internal note does not', () => {
  const view = buildQuoteView({
    status: 'ok', lang: 'it', company: {}, client: {}, quote, revision: { no: 1, printedRef: 'T-1', sentAt: '2026-12-20', validUntil: null },
    totals: {}, state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-20',
  });
  assert.deepEqual(view.modules.map(module => module.end === true), [true, false]);
  assert.doesNotMatch(JSON.stringify(view), /portiere/);
});
