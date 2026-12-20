import test from 'node:test';
import assert from 'node:assert/strict';
import { canPrewarmPdf } from '../src/services/pdfLoader.ts';

test('background preparation respects offline, data saver and very slow connections', () => {
  assert.equal(canPrewarmPdf({ onLine: false }), false);
  assert.equal(canPrewarmPdf({ onLine: true, connection: { saveData: true } }), false);
  assert.equal(canPrewarmPdf({ onLine: true, connection: { effectiveType: '2g' } }), false);
  assert.equal(canPrewarmPdf({ onLine: true, connection: { effectiveType: 'slow-2g' } }), false);
  assert.equal(canPrewarmPdf({ onLine: true, connection: { effectiveType: '4g' } }), true);
  assert.equal(canPrewarmPdf({ onLine: true }), true);
});

test('the PDF module is requested once and the second export reuses the cached promise', async () => {
  const { loadPdfService } = await import('../src/services/pdfLoader.ts');
  let requests = 0;
  const importer = () => { requests++; return Promise.resolve({ marker: true }); };
  const first = loadPdfService(importer);
  assert.equal(loadPdfService(importer), first);
  await first;
  assert.equal(await loadPdfService(importer), await first);
  assert.equal(requests, 1);
});
