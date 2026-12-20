import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const fonts = new URL('../public/assets/fonts/', import.meta.url);

// Synthetic interior quote rooms (#77, #78): the PDF rows must match the shared domain rows.
const room = (id, extras, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura',
  paintCostPerSqm: 8, ceilingPaintCost: 6, dimensions: { length: 0, width: 0, height: 0 },
  areaWalls: 28, areaCeiling: 12, totalArea: 40, extras, roomTotalCost: 0, ...patch,
});

test('PDF room rows use the painting billing mode and the applied custom area', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-pdf-rooms-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const bundle = join(temp, 'pdf.cjs');
  await build({
    entryPoints: [new URL('../src/services/pdfService.ts', import.meta.url).pathname],
    bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    define: { 'import.meta.env': '{"BASE_URL":"/"}' }, logLevel: 'silent',
  });
  const previousFetch = globalThis.fetch;
  const previousFileReader = globalThis.FileReader;
  t.after(() => { globalThis.fetch = previousFetch; globalThis.FileReader = previousFileReader; });
  let fetches = 0;
  globalThis.fetch = async url => {
    fetches++;
    return new Response(await readFile(new URL(String(url).split('/').at(-1), fonts)));
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = 'data:font/ttf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onloadend();
    }
  };
  const { generatePDF } = require(bundle);
  const base = { id: 'pdf-rooms', quoteNumber: 'T-1', date: '19/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0 };

  // An emptied custom area on an 80 m² room must not produce a document at all.
  const incomplete = room('X', [{ id: 'c', name: 'Extra prova', type: 'per_sqm', price: 10, appliedSurface: 'custom', manualArea: 0 }],
    { areaWalls: 68, areaCeiling: 12, totalArea: 80 });
  await assert.rejects(generatePDF({ ...base, rooms: [incomplete] }, {}, {}), /superficie maggiore di zero per «Extra prova»/);
  await assert.rejects(generatePDF({ ...base, rooms: [room('Y', [{ id: 'p', name: 'Tinteggiatura', type: 'a_corpo', price: 1 }])] }, {}, {}), /non è supportata/);
  assert.equal(fetches, 0);

  const quote = {
    ...base,
    rooms: [
      room('A', [{ id: 'p', name: 'Tinteggiatura', type: 'per_hour', price: 25, quantity: 3 }]),
      room('B', [{ id: 'p', name: 'Tinteggiatura', type: 'fixed', price: 450, quantity: 1 }]),
      room('C', [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 8 }], { priceMode: 'split', ceilingPaintType: 'Traspirante' }),
      room('D', [{ id: 'c', name: 'Extra prova', type: 'per_sqm', price: 10, appliedSurface: 'custom', manualArea: 3 }],
        { areaWalls: 68, areaCeiling: 12, totalArea: 80 }),
    ],
  };
  const doc = await generatePDF(quote, { name: 'Cliente Prova' }, { name: 'Ditta Prova' }, { hideFooter: true });
  const file = join(temp, 'rooms.pdf');
  await writeFile(file, Buffer.from(doc.output('arraybuffer')));
  let text;
  try {
    text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  } catch (error) {
    if (error.code === 'ENOENT') return t.diagnostic('pdftotext unavailable. PDF creation verified only.');
    throw error;
  }

  const section = id => text.slice(text.indexOf(`Ambiente ${id}`));
  assert.match(section('A').replace(/\s+/g, ' '), /Tinteggiatura 3 h 25,00 € 75,00 € Idropittura/);
  assert.match(section('B').replace(/\s+/g, ' '), /Tinteggiatura 1 un 450,00 € 450,00 € Idropittura/);
  const c = section('C').replace(/\s+/g, ' ');
  assert.match(c, /Tinteggiatura · Pareti 28 m² 8,00 € 224,00 € Idropittura/);
  assert.match(c, /Tinteggiatura · Soffitto 12 m² 6,00 € 72,00 € Traspirante/);
  const d = section('D').replace(/\s+/g, ' ');
  assert.match(d, /Extra prova 3 m² 10,00 € 30,00 €/);
  assert.doesNotMatch(text, /800,00/);
  // Sum of rows (75 + 450 + 224 + 72 + 30) equals the subtotal before discount.
  assert.match(text.replace(/\s+/g, ' '), /Totale imponibile 851,00 €/);
});
