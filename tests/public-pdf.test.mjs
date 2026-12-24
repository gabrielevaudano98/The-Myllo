// «Scarica PDF» on the customer page (#57 C4, #67): the public payload becomes the PDF generator's input
// without adding personal data, and the generator prints it in Italian or English. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { disposePdfHarness, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';

const require = createRequire(import.meta.url);

const payload = {
  status: 'ok', lang: 'it',
  company: { name: 'Synthetic Studio', city: 'Torino', logo: 'data:image/png;base64,iVBORw0KGgo=' },
  client: { name: 'Synthetic Client' },
  quote: {
    type: 'INTERNI', date: '01/12/2026', subject: 'Synthetic painting', discount: 0,
    rooms: [{ id: 'r1', name: 'Room A', surfaceType: 'PARETI', priceMode: 'unified', paintType: 'Synthetic paint', paintCostPerSqm: 10,
      areaWalls: 40, areaCeiling: 0, totalArea: 40, dimensions: { length: 4, width: 6, height: 2 },
      extras: [{ id: 'p', name: 'Painting', kind: 'painting', price: 10, type: 'per_sqm' }] }],
    pricing: { vat: { mode: 'rate', ratePct: 10 } },
  },
  revision: { no: 1, printedRef: '2026/45', sentAt: '2026-12-01T10:00:00Z', validUntil: '2027-01-15' },
  totals: {}, state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-15T23:00:00Z',
};

test.after(disposePdfHarness);

test('customer PDF: only the public data, file name and language from the link, IT and EN', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-public-pdf-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const outfile = join(temp, 'input.cjs');
  await build({ entryPoints: [new URL('../src/public/pdf.ts', import.meta.url).pathname], bundle: true, platform: 'node', format: 'cjs', outfile,
    define: { 'import.meta.env': '{"BASE_URL":"/"}' }, logLevel: 'silent' });
  const { pdfInput } = require(outfile);

  for (const [lang, fileName, words] of [['it', 'Preventivo_2026-45.pdf', /Preventivo/], ['en', 'Quote_2026-45.pdf', /Quote/]]) {
    const input = pdfInput({ ...payload, lang });
    assert.equal(input.fileName, fileName);
    assert.equal(input.quote.pdfLanguage, lang);
    assert.equal(input.quote.quoteNumber, '2026/45');
    assert.equal(pdfInput({ ...payload, lang, quote: { ...payload.quote, clientKind: 'consumer' } }).quote.clientKind, 'consumer'); // withdrawal page
    const style = { template: 'fascia', color: '#1f4e8c', font: 'moderno', logoSize: 'l' };
    assert.deepEqual(pdfInput({ ...payload, lang, company: { ...payload.company, pdfStyle: style } }).settings.pdfStyle, style); // same look as the company's own PDF
    assert.deepEqual(input.client, { id: '', name: 'Synthetic Client' });
    assert.equal(input.settings.logo, null); // the raw data URL never reaches the generator without its size
    const pdf = await renderPdf({ ...input, options: { translate: false } });
    t.after(pdf.dispose);
    assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
    if (!popplerAvailable) continue;
    assert.match(pdf.text, words);
    assert.match(pdf.text, /Synthetic painting/); // the professional's words stay as written
    assert.match(pdf.text, lang === 'it' ? /440,00/ : /440\.00/);
  }
});
