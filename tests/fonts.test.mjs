import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const css = read('src/index.css');

test('index.html and styles load no remote fonts', () => {
  for (const file of ['index.html', 'src/index.css', 'tailwind.config.js']) {
    assert.doesNotMatch(read(file), /fonts\.(googleapis|gstatic)\.com/, file);
  }
});

test('@font-face points to existing files, swaps, and has a fallback stack', () => {
  const faces = [...css.matchAll(/@font-face\s*{[^}]*}/g)].map(m => m[0]);
  const work = faces.filter(f => /font-family:\s*"Work Sans"/.test(f));
  assert.ok(work.length, 'Work Sans @font-face missing');
  for (const face of work) {
    assert.match(face, /font-display:\s*swap/);
    const url = face.match(/url\("([^"]+)"\)/)[1];
    assert.ok(existsSync(new URL(`public${url}`, root)), `${url} missing`);
  }
  assert.ok(existsSync(new URL('public/assets/fonts/WorkSans-OFL.txt', root)), 'licence missing');
  assert.match(css, /--ui-font:\s*"Work Sans",\s*"Work Sans Fallback",[^;]*sans-serif/);
  assert.match(css, /size-adjust/);
});

// #58 C2: the font is split by script and is not preloaded, so it never competes with the first
// script download; the Latin part covers Italian and the app's punctuation, the rest is on demand.
test('Work Sans is split by script, Latin first, nothing preloaded', () => {
  const faces = [...css.matchAll(/@font-face\s*{[^}]*}/g)].map(m => m[0]).filter(f => /font-family:\s*"Work Sans"/.test(f));
  assert.equal(faces.length, 2);
  const ranges = faces.map(face => face.match(/unicode-range:\s*([^;]+);/)?.[1]);
  assert.ok(ranges.every(Boolean), 'each subset declares its unicode-range');
  const covers = (range, code) => range.split(',').some(part => {
    const [lo, hi = lo] = part.trim().replace(/^U\+/i, '').split('-').map(v => parseInt(v, 16));
    return code >= lo && code <= hi;
  });
  const latin = ranges.find(range => covers(range, 0x41));
  for (const ch of 'àèéìòùÀÈÉÌÒÙ’‘“”«»·–—…€') assert.ok(covers(latin, ch.codePointAt(0)), `${ch} in the Latin subset`);
  assert.ok(ranges.some(range => covers(range, 0x142)), 'ł served by the extended subset');
  assert.doesNotMatch(read('index.html'), /rel="preload"[^>]*font/, 'no font preload: it would share the first download');
});

test('declared weight range covers every weight used by the CSS', () => {
  const [, lo, hi] = css.match(/font-weight:\s*(\d+)\s+(\d+)/);
  const weights = new Set();
  for (const file of ['src/index.css', ...['src/styles'].flatMap(() => [])]) void file;
  const { readdirSync } = require_('node:fs');
  for (const f of readdirSync(new URL('src/styles/', root))) {
    for (const m of read(`src/styles/${f}`).matchAll(/font-weight:\s*(\d{3})/g)) weights.add(Number(m[1]));
  }
  for (const m of css.matchAll(/font-weight:\s*(\d{3})\s*;/g)) weights.add(Number(m[1]));
  for (const w of weights) assert.ok(w >= Number(lo) && w <= Number(hi), `weight ${w} outside ${lo}-${hi}`);
});

function require_(name) { return createRequire(import.meta.url)(name); }

test('PDF embeds Work Sans (regular and bold) and extracts special characters', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-font-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const bundle = join(temp, 'pdf.cjs');
  await build({
    entryPoints: [new URL('src/services/pdfService.ts', root).pathname], bundle: true, platform: 'node', format: 'cjs',
    outfile: bundle, define: { 'import.meta.env': '{"BASE_URL":"/"}' }, logLevel: 'silent',
  });
  const prevFetch = globalThis.fetch, prevReader = globalThis.FileReader;
  t.after(() => { globalThis.fetch = prevFetch; globalThis.FileReader = prevReader; });
  globalThis.fetch = async url => new Response(await readFile(new URL(`public/assets/fonts/${String(url).split('/').at(-1)}`, root)));
  globalThis.FileReader = class {
    async readAsDataURL(blob) { this.result = 'data:font/ttf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64'); this.onloadend(); }
  };
  const { generatePDF } = createRequire(import.meta.url)(bundle);
  const text = '€ m² Łódź Côte d’Azur àèéìòù';
  const doc = await generatePDF({ id: 'f', quoteNumber: '1', date: '01/01/2026', type: 'GENERICA', pdfLanguage: 'it', notes: text, subject: text, workItems: [{ name: text, title: text, price: 10, qty: 1, billing: 'fixed' }] }, { name: 'Łódź' }, { name: 'Côte d’Azur' });
  const bytes = Buffer.from(doc.output('arraybuffer'));
  const latin = bytes.toString('latin1');
  assert.match(latin, /\/BaseFont \/WorkSans/);
  assert.ok((latin.match(/\/FontFile2/g) || []).length >= 2, 'regular and bold must both be embedded');
  const pdf = join(temp, 'q.pdf');
  await writeFile(pdf, bytes);
  let fonts, out;
  try {
    fonts = execFileSync('pdffonts', [pdf], { encoding: 'utf8' });
    out = execFileSync('pdftotext', [pdf, '-'], { encoding: 'utf8' });
  } catch (error) {
    if (error.code === 'ENOENT') return t.diagnostic('poppler unavailable');
    throw error;
  }
  const used = fonts.split('\n').filter(line => /WorkSans/.test(line));
  assert.ok(used.length >= 2 && used.every(line => /\byes\s+(yes|no)\s+(yes|no)\s+\d+/.test(line)), fonts);
  for (const part of ['€', 'm²', 'Łódź', 'Côte d’Azur', 'àèéìòù']) assert.ok(out.includes(part), `missing ${part}`);
});
