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
const { publicRoomNote, hasPendingClientNote } = await import('../src/domain/roomNotes.ts').catch(() => ({}));

const room = (id, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura',
  paintCostPerSqm: 8, dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 28, areaCeiling: 12, totalArea: 40,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 8 }], roomTotalCost: 0, ...patch,
});

test('legacy client notes stay internal until reviewed (domain rule)', async () => {
  const domain = publicRoomNote ? { publicRoomNote, hasPendingClientNote } : await import('../src/domain/roomNotes.ts');
  assert.equal(domain.publicRoomNote({ clientNotes: 'x' }), '');
  assert.equal(domain.hasPendingClientNote({ clientNotes: 'x' }), true);
  assert.equal(domain.publicRoomNote({ clientNotes: ' x ', clientNotesReviewed: true }), 'x');
  assert.equal(domain.hasPendingClientNote({ clientNotes: '' }), false);
});

test('only the reviewed client note reaches the PDF text and the translation request', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-pdf-notes-'));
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
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/translate')) {
      sent.push(String(init.body));
      return new Response(JSON.stringify({ translatedHtml: JSON.parse(init.body).html }), { status: 200 });
    }
    return new Response(await readFile(new URL(String(url).split('/').at(-1), fonts)));
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = 'data:font/ttf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onloadend();
    }
  };
  const { generatePDF } = require(bundle);
  const quote = {
    id: 'q', quoteNumber: 'T-1', date: '19/12/2026', type: 'INTERNI', pdfLanguage: 'en', discount: 0,
    rooms: [
      room('A', { internalNotes: 'INTERNOALFA', clientNotes: 'CLIENTEALFA', clientNotesReviewed: true }),
      room('B', { internalNotes: 'INTERNOBETA', clientNotes: 'LEGACYBETA' }),
    ],
  };
  const doc = await generatePDF(quote, { name: 'Cliente Prova' }, { name: 'Ditta Prova' }, { hideFooter: true });
  const file = join(temp, 'notes.pdf');
  const bytes = Buffer.from(doc.output('arraybuffer'));
  await writeFile(file, bytes);

  assert.ok(sent.some(body => body.includes('CLIENTEALFA')), 'public note is translated');
  for (const body of sent) assert.doesNotMatch(body, /INTERNO|LEGACYBETA/, 'internal/legacy notes never sent to translation');
  assert.ok(!bytes.toString('latin1').includes('INTERNOALFA'), 'raw attachment bytes carry no internal note');
  let text;
  try { text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }); }
  catch (error) { if (error.code === 'ENOENT') return t.diagnostic('pdftotext unavailable'); throw error; }
  assert.match(text, /CLIENTEALFA/);
  assert.doesNotMatch(text, /INTERNOALFA|INTERNOBETA|LEGACYBETA/);
  assert.ok(text.indexOf('CLIENTEALFA') > text.indexOf('Ambiente A') && text.indexOf('CLIENTEALFA') < text.indexOf('Ambiente B'), 'note sits under its room');
});
