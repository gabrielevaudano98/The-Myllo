// Reusable PDF content harness (#128). Bundles pdfService once, generates a PDF from a
// synthetic quote and returns per-page text, page count, fonts and word boxes.
// Not a test file: lives outside tests/*.test.mjs so `npm test` does not run it.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const fontDir = new URL('../../public/assets/fonts/', import.meta.url);
let loaded;

const hasTool = tool => { try { execFileSync(tool, ['-v'], { stdio: 'ignore' }); return true; } catch (e) { return e.code !== 'ENOENT'; } };
export const popplerAvailable = hasTool('pdftotext');
export const rasterAvailable = hasTool('pdftoppm');

async function loadService() {
  if (loaded) return loaded;
  const dir = await mkdtemp(join(tmpdir(), 'myllo-pdfc-'));
  const bundle = join(dir, 'pdf.cjs');
  await build({
    entryPoints: [new URL('../../src/services/pdfService.ts', import.meta.url).pathname],
    bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    define: { 'import.meta.env': '{"BASE_URL":"/"}' }, logLevel: 'silent',
  });
  loaded = { dir, service: require(bundle) };
  return loaded;
}

/** Remove the temp bundle. Call from t.after / after(). */
export async function disposePdfHarness() {
  if (loaded) { await rm(loaded.dir, { recursive: true, force: true }); loaded = undefined; }
}

function mockFonts(translateFetch) {
  const previous = { fetch: globalThis.fetch, FileReader: globalThis.FileReader };
  globalThis.fetch = async (url, init) => {
    if (String(url) === '/api/translate') {
      if (translateFetch) return translateFetch(url, init);
      throw new Error('translation unavailable in tests');
    }
    return new Response(await readFile(new URL(String(url).split('/').at(-1), fontDir)));
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = 'data:font/ttf;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onloadend();
    }
  };
  return () => { globalThis.fetch = previous.fetch; globalThis.FileReader = previous.FileReader; };
}

/**
 * Generate a PDF and extract its content.
 * @returns {{ pageCount, pages: string[], text, fonts: string[], words: {page,xMin,yMin,xMax,yMax,text}[][], bytes, file, dispose }}
 */
export async function generateRaw({ quote, client = {}, settings = {}, options, translateFetch } = {}) {
  const { service } = await loadService();
  const restore = mockFonts(translateFetch);
  try { return { service, doc: await service.generatePDF(quote, client, settings, options) }; } finally { restore(); }
}

export async function renderPdf({ quote, client = {}, settings = {}, options } = {}) {
  const { service } = await loadService();
  const restore = mockFonts();
  let doc;
  try { doc = await service.generatePDF(quote, client, settings, options); } finally { restore(); }
  const bytes = Buffer.from(doc.output('arraybuffer'));
  const dir = await mkdtemp(join(tmpdir(), 'myllo-pdfc-out-'));
  const file = join(dir, 'quote.pdf');
  await writeFile(file, bytes);
  const pageCount = doc.getNumberOfPages();
  const result = { pageCount, bytes, file, dispose: () => rm(dir, { recursive: true, force: true }) };
  if (!popplerAvailable) return { ...result, pages: [], text: '', fonts: [], words: [] };
  const pages = [];
  const words = [];
  for (let page = 1; page <= pageCount; page++) {
    const args = ['-f', String(page), '-l', String(page)];
    pages.push(execFileSync('pdftotext', [...args, '-layout', file, '-'], { encoding: 'utf8' }));
    const bbox = execFileSync('pdftotext', [...args, '-bbox', file, '-'], { encoding: 'utf8' });
    words.push([...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)/g)]
      .map(m => ({ page, xMin: +m[1], yMin: +m[2], xMax: +m[3], yMax: +m[4], text: m[5] })));
  }
  let fonts = [];
  try {
    fonts = execFileSync('pdffonts', [file], { encoding: 'utf8' }).split('\n').slice(2).map(l => l.split(/\s+/)[0]).filter(Boolean);
  } catch { /* pdffonts optional */ }
  return { ...result, pages, text: pages.join('\n'), fonts, words };
}

export const normalize = text => text.replace(/\s+/g, ' ').trim();

/** Rasterize every page to PNG (deterministic 50 dpi) and return file paths, or [] without pdftoppm. */
export function rasterize(file, dpi = 50) {
  if (!rasterAvailable) return [];
  const prefix = file.replace(/\.pdf$/, '-page');
  execFileSync('pdftoppm', ['-r', String(dpi), '-png', file, prefix]);
  return execFileSync('ls', [file.replace(/[^/]+$/, '')], { encoding: 'utf8' }).split('\n')
    .filter(name => name.includes('-page') && name.endsWith('.png')).sort().map(name => join(file.replace(/[^/]+$/, ''), name));
}

// Footer hairline (pdfService footerTop): 25 mm from the bottom with the company footer, 14 mm when it is hidden.
export const PAGE = { width: 595.3, height: 841.9, footerTop: 841.9 - 25 * 72 / 25.4, footerTopHidden: 841.9 - 14 * 72 / 25.4 };
