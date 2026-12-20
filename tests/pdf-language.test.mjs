import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { resolvePdfLanguage } from '../src/domain/pdfLanguage.ts';

// #33: document language, then client language, then Italian.
test('document language wins over the client language', () => {
  assert.equal(resolvePdfLanguage('fr', 'en'), 'fr');
});
test('a document without preference inherits the client language', () => {
  assert.equal(resolvePdfLanguage(undefined, 'en'), 'en');
  assert.equal(resolvePdfLanguage('', 'EN'), 'en');
});
test('without any preference, or with unknown values, Italian is used', () => {
  assert.equal(resolvePdfLanguage(undefined, undefined), 'it');
  assert.equal(resolvePdfLanguage('xx', null), 'it');
  assert.equal(resolvePdfLanguage('xx', 'en'), 'en');
});

async function loadDb() {
  const out = await build({
    entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
    plugins: [{
      name: 'stub', setup(b) {
        b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
        b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: 'export const supabase = { from: (...a) => globalThis.__fake(...a) };\nexport const neonAuth = {};', loader: 'js',
        }));
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}

test('create and update payloads carry pdf_language', async () => {
  const db = await loadDb();
  const writes = [];
  globalThis.__fake = () => {
    const b = {
      insert: p => { writes.push(['insert', p]); return b; },
      update: p => { writes.push(['update', p]); return b; },
      match: () => b, select: () => b, single: async () => ({ data: {}, error: null }),
    };
    return b;
  };
  const client = { id: 'c1', name: 'Synthetic', address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', pdfLanguage: 'en', createdAt: '2025-01-01T00:00:00Z' };
  await db.createClient(client, 'u');
  await db.updateClient(client, 'u');
  assert.equal(writes[0][1].pdf_language, 'en');
  assert.equal(writes[1][1].pdf_language, 'en');
});
