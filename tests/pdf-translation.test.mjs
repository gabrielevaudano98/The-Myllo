import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { disposePdfHarness, generateRaw } from './helpers/pdfContent.mjs';

after(disposePdfHarness);

const quote = {
  id: 'q', quoteNumber: 'T-82', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'en', discount: 0, rooms: [],
  subject: 'Oggetto', notes: 'Note uno',
  workItems: [
    { name: 'Voce A', title: 'Titolo A', price: 10, qty: 1, billing: 'fixed' },
    { name: 'Voce A', title: 'Titolo A', price: 10, qty: 1, billing: 'fixed' },
    { name: 'Voce B', title: 'Titolo B', price: 10, qty: 1, billing: 'fixed' },
  ],
};
const ok = (body) => new Response(JSON.stringify({ translatedHtml: body }), { status: 200 });
const textOf = init => JSON.parse(init.body).html;

test('deduplicates requests per text and language, reports progress (#82)', async () => {
  const seen = [];
  const progress = [];
  const { service, doc } = await generateRaw({ quote, translateFetch: async (_u, init) => { seen.push(textOf(init)); return ok(textOf(init)); }, options: { onProgress: p => progress.push(p) } });
  assert.equal(new Set(seen).size, seen.length, 'no duplicate requests');
  assert.deepEqual(service.getUntranslatedBlocks(doc), []);
  assert.ok(progress.length >= 2);
  const last = progress.at(-1);
  assert.equal(last.completed, last.total);
  assert.equal(last.total, seen.length);
});

test('network interrupted at the third item lists untranslated blocks; retry requests only those (#82)', async () => {
  let n = 0;
  const cache = new Map();
  const first = await generateRaw({ quote, options: { translationCache: cache }, translateFetch: async (_u, init) => {
    if (++n >= 3) throw new TypeError('network down');
    return ok(textOf(init));
  } });
  const blocks = first.service.getUntranslatedBlocks(first.doc);
  assert.ok(blocks.length >= 1);
  assert.ok(first.doc.getNumberOfPages() >= 1, 'draft document still produced');
  assert.ok(blocks.every(b => b.lang === 'en' && b.reason));
  const retried = [];
  const second = await generateRaw({ quote, options: { translationCache: cache }, translateFetch: async (_u, init) => { retried.push(textOf(init)); return ok(textOf(init)); } });
  assert.deepEqual(second.service.getUntranslatedBlocks(second.doc), []);
  assert.deepEqual([...new Set(retried)].sort(), blocks.map(b => b.text.startsWith('<') ? b.text : `<p>${b.text}</p>`).sort());
});

test('timeout is reported as an untranslated block, not a hang (#82)', async () => {
  const { service, doc } = await generateRaw({ quote: { ...quote, workItems: [], notes: '' }, options: { translationTimeoutMs: 20 },
    translateFetch: (_u, init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))) });
  const blocks = service.getUntranslatedBlocks(doc);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].reason, /timed out/);
});

test('cancellation rejects with AbortError and ignores late responses (#82)', async () => {
  const controller = new AbortController();
  let release;
  const gate = new Promise(r => { release = r; });
  const run = generateRaw({ quote, options: { signal: controller.signal }, translateFetch: async (_u, init) => { await gate; return ok(textOf(init)); } });
  setTimeout(() => { controller.abort(); release(); }, 30);
  await assert.rejects(run, { name: 'AbortError' });
  await assert.rejects(generateRaw({ quote, options: { signal: controller.signal } }), { name: 'AbortError' });
});

test('explicit export in the original language makes no requests (#82)', async () => {
  let calls = 0;
  const { service, doc } = await generateRaw({ quote: { ...quote, pdfLanguage: 'it' }, translateFetch: async () => { calls++; throw new Error('no'); } });
  assert.equal(calls, 0);
  assert.deepEqual(service.getUntranslatedBlocks(doc), []);
});
