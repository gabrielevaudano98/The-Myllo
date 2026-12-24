// «Prima e dopo» page of the PDF (#61): only on request, complete pairs only, same bytes without the flag.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { disposePdfHarness, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';

const skip = popplerAvailable ? false : 'pdftotext unavailable';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const previousImage = globalThis.Image;
before(() => {
  globalThis.Image = class {
    width = 400; height = 300; naturalWidth = 400; naturalHeight = 300;
    set src(value) { queueMicrotask(() => value ? this.onload() : this.onerror()); }
  };
});
after(async () => { globalThis.Image = previousImage; await disposePdfHarness(); });

const photo = (id, phase, extra = {}) => ({ id, name: id, dataUrl: PNG, ...(phase ? { phase } : {}), ...extra });
const quote = (photos, extra = {}) => ({ id: 'ba', quoteNumber: 'S-1', date: '24/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0, workItems: [],
  rooms: [{ id: 'r1', name: 'Soggiorno', workItems: [], referencePhotos: photos, total: 0 }], renderingPhotos: [], ...extra });
const client = { name: 'Cliente Sintetico' };
const settings = { name: 'Bottega Sintetica' };
const noAttachments = { imageSelection: { entries: [] } };
const render = (data, options = noAttachments, look) => renderPdf({ quote: data, client, settings: look ? { ...settings, pdfStyle: look } : settings, options });
const pair = [photo('a', 'before'), photo('b', 'after')];

test('printed only on request, beside each other, in every look and language', { skip }, async () => {
  const plain = await render(quote(pair));
  assert.ok(!plain.text.includes('Prima e dopo'));
  for (const template of ['classico', 'fascia', 'essenziale']) {
    const pdf = await render(quote(pair, { beforeAfterInPdf: true }), noAttachments, { template });
    assert.equal(pdf.pageCount, plain.pageCount + 1);
    const page = pdf.pages.at(-1);
    for (const text of ['Prima e dopo', 'Soggiorno', 'Prima', 'Dopo']) assert.ok(page.includes(text), `${template}: ${text}`);
    const captions = pdf.words.at(-1).filter(word => word.text === 'Prima' || word.text === 'Dopo').slice(-2);
    assert.ok(Math.abs(captions[0].yMin - captions[1].yMin) < 1);
    assert.ok(captions[0].xMin < captions[1].xMin);
  }
  assert.ok((await render(quote(pair, { beforeAfterInPdf: true, pdfLanguage: 'en' }))).pages.at(-1).includes('Before and after'));
});

test('incomplete, internal or unreadable pairs and a copy without photos print no page', { skip }, async () => {
  const pages = async (photos, options) => (await render(quote(photos, { beforeAfterInPdf: true }), options)).text.includes('Prima e dopo');
  assert.equal(await pages([photo('a', 'before')]), false);
  assert.equal(await pages([photo('a', 'before'), photo('b', 'after', { visibility: 'internal' })]), false);
  assert.equal(await pages([photo('a', 'before'), photo('b', 'after', { dataUrl: '' })]), false);
  assert.equal(await pages(pair, { showImages: false }), false);
});

test('many pairs flow over pages without leaving the sheet', { skip }, async () => {
  const photos = Array.from({ length: 5 }, (_, i) => [photo(`a${i}`, 'before'), photo(`b${i}`, 'after')]).flat();
  const pdf = await render(quote(photos, { beforeAfterInPdf: true }));
  assert.equal(pdf.text.match(/Soggiorno/g).length, (await render(quote(photos))).text.match(/Soggiorno/g).length + 1);
  for (const word of pdf.words.flat()) assert.ok(word.yMax <= 842);
});
