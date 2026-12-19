import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const fixturePath = new URL('../public/assets/fonts/', import.meta.url);

test('embeds Work Sans and keeps long A4 quote content clear of its footer', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-pdf-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const bundle = join(temp, 'pdf.cjs');
  await build({
    entryPoints: [new URL('../src/services/pdfService.ts', import.meta.url).pathname],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundle,
    define: { 'import.meta.env': '{"BASE_URL":"/install/"}' },
    logLevel: 'silent',
  });

  const previousFetch = globalThis.fetch;
  const previousFileReader = globalThis.FileReader;
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.FileReader = previousFileReader;
  });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push(url);
    if (url === '/api/translate') return Response.json({ translatedHtml: JSON.parse(options.body).html });
    assert.match(url, /^\/install\/assets\/fonts\/WorkSans-/);
    return new Response(await readFile(new URL(url.split('/').at(-1), fixturePath)));
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = 'data:font/ttf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onloadend();
    }
  };

  const { generatePDF, preparePdfFonts, PdfFontError } = require(bundle);
  // Invalid quote discounts must never produce a document or touch font/translation resources.
  for (const discount of [-10, 110, Infinity]) {
    await assert.rejects(generatePDF({ type: 'GENERICA', discount, workItems: [{ billing: 'fixed', price: 100 }] }, {}, {}), /sconto/i);
  }
  assert.equal(requests.length, 0);
  const normalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(generatePDF({ type: 'GENERICA' }, {}, {}), PdfFontError);
  globalThis.fetch = normalFetch;
  await preparePdfFonts();
  const client = { name: 'Łukasz Północ', address: 'Via degli Artigiani 21' };
  const settings = { name: 'Bottega Fresco', email: 'info@example.test', footnote: 'Termine verificabile' };
  const quote = {
    id: 'myllo-test', quoteNumber: '2026/003', date: '12/12/2026', type: 'GENERICA', pdfLanguage: 'pl',
    subject: 'Restauro ' + 'dettagliato '.repeat(60) + 'N'.repeat(200),
    rooms: [],
    customModules: [{ title: 'Modulo descrittivo', content: '<p>Sezione lunga '.repeat(220) + 'FINE-MODULO</p>' }],
    notes: 'Note di consegna\n'.repeat(50) + 'FINE-NOTE',
    discount: 10,
    workItems: Array.from({ length: 60 }, (_, index) => ({
      name: index === 59 ? 'ULTIMA-VOCE' : 'Lavorazione di finitura',
      title: 'Dettaglio', price: 4.125, qty: 1.625, billing: index === 0 ? 'per_hour' : 'per_sqm',
    })),
  };
  const doc = await generatePDF(quote, client, settings);
  const bytes = Buffer.from(doc.output('arraybuffer'));
  assert.ok(doc.getNumberOfPages() >= 5);
  assert.equal(requests.filter(path => path.endsWith('.ttf')).length, 2);
  assert.match(bytes.toString('latin1'), /\/BaseFont \/WorkSans/);
  const pdfPath = join(temp, 'quote.pdf');
  await writeFile(pdfPath, bytes);
  let bbox;
  try {
    bbox = execFileSync('pdftotext', ['-bbox', pdfPath, '-'], { encoding: 'utf8' });
  } catch (error) {
    if (error.code === 'ENOENT') return t.diagnostic('pdftotext unavailable. Font embedding and PDF creation verified.');
    throw error;
  }
  assert.match(bbox, /Łukasz/);
  assert.match(bbox, /FINE-MODULO/);
  assert.match(bbox, /FINE-NOTE/);
  assert.match(bbox, /ULTIMA-VOCE/);
  assert.match(bbox, /4,125/);
  assert.match(bbox, /1,625/);
  assert.match(bbox, /m²/);
  for (const word of bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)/g)) {
    const [, xMin, yMin, xMax, yMax, text] = word;
    assert.ok(Number(xMin) >= 0 && Number(xMax) <= 595.3, `Horizontal overflow: ${text}`);
    assert.ok(Number(yMin) >= 0 && Number(yMax) <= 841.9, `Vertical overflow: ${text}`);
    assert.ok(Number(yMax) < 760 || Number(yMin) > 770, `Content crossed the footer boundary: ${text}`);
  }

  // Verify the actual PDF net amount (not only the shared calculator) at the
  // accepted discount boundaries with text extraction from synthetic PDFs.
  for (const [discount, expected] of [[0, '100,00'], [0.01, '99,99'], [99.99, '0,01'], [100, '0,00']]) {
    const example = await generatePDF({
      ...quote, pdfLanguage: 'it', subject: 'Preventivo di prova', customModules: [], notes: '',
      discount, workItems: [{ name: 'Lavorazione di prova', price: 100, qty: 1, billing: 'fixed' }],
    }, client, settings);
    const file = join(temp, `discount-${discount}.pdf`);
    await writeFile(file, Buffer.from(example.output('arraybuffer')));
    const extracted = execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' });
    assert.ok(extracted.replace(/\s+/g, ' ').includes(`TOTALE NETTO PREVENTIVATO ${expected} €`), extracted);
  }

});
