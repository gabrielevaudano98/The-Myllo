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
