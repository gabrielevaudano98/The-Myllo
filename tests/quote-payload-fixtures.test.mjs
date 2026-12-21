import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';

// #27: old / incomplete / nested / future quote payloads across the readers, with round-trip proof.
// The same fixture file is loaded into Postgres by scripts/verify-migrations.sh.
const compiled = await build({ entryPoints: ['src/services/contracts/records.ts'], bundle: true, write: false, format: 'esm' });
const c = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const { cases } = JSON.parse(readFileSync(new URL('./fixtures/quote-payloads.json', import.meta.url), 'utf8'));
const row = (k) => ({ id: k.id, client_id: 'c1', quote_number: 1, quote_data: k.payload });

for (const k of cases) {
  test(`payload ${k.id}: ${k.kind}`, () => {
    const before = structuredClone(k.payload);
    const parsed = c.parseQuoteRow(row(k));
    assert.equal(parsed.kind, k.kind);
    if (k.kind === 'unreadable') {
      assert.equal(parsed.quote.reason, k.reason);
      assert.equal(parsed.quote.raw, k.payload, 'original returned as the same object');
    } else {
      assert.equal(parsed.quote.id, k.id);
      assert.ok(Array.isArray(parsed.quote.rooms) && Array.isArray(parsed.quote.customModules));
    }
    assert.deepEqual(k.payload, before, 'reading never mutates the payload');
    // Same decision through the archive mapper (paginated/IndexedDB path uses the same row shape).
    const mapped = c.mapClientRows([{ id: 'c1' }], [row(k)]);
    assert.equal(mapped.orphanQuotes.length, 0);
    assert.equal(mapped.clients[0].quotes.length + mapped.clients[0].unreadableQuotes.length, 1);
  });
}

test('nested values survive in readable quotes (rooms, modules, zero values)', () => {
  const k = cases.find(x => x.id === 'q-v1-complete');
  const { quote } = c.parseQuoteRow(row(k));
  assert.deepEqual(quote.rooms, k.payload.rooms);
  assert.deepEqual(quote.customModules, k.payload.customModules);
  assert.equal(quote.discount, 5);
});

test('unknown top-level fields of a readable record are kept in Quote so a save writes them back (#27)', () => {
  const k = cases.find(x => x.id === 'q-unknown-ext');
  const { quote } = c.parseQuoteRow(row(k));
  assert.deepEqual(quote.futureExtension, { a: [1, { b: null }] });
  assert.equal('schemaVersion' in quote, false, 'the storage version is re-stamped on write, not carried in memory');
  assert.deepEqual(k.payload.futureExtension, { a: [1, { b: null }] }, 'the stored JSON is untouched by a read');
  // Write-side proof (Data API payloads and the offline replay): tests/unknown-fields-write.test.mjs.
});
