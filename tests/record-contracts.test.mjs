import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// #37, ADR 0009: runtime contracts at the data boundaries. Old, incomplete and future payloads are
// tolerated or flagged; nothing is coerced destructively, mutated or dropped.
const compiled = await build({ entryPoints: ['src/services/contracts/records.ts'], bundle: true, write: false, format: 'esm' });
const c = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const frozen = value => structuredClone(value);

test('quote payload inspection matches the #27 read-only rules', () => {
  assert.equal(c.inspectQuoteRecord({}), null);
  assert.equal(c.inspectQuoteRecord({ schemaVersion: 1, rooms: [], discount: 0 }), null);
  assert.equal(c.inspectQuoteRecord({ schemaVersion: c.SUPPORTED_QUOTE_SCHEMA_VERSION + 1 }).reason, 'future-version');
  for (const bad of [null, 'x', [], 3]) assert.equal(c.inspectQuoteRecord(bad).reason, 'invalid-shape');
  for (const bad of [{ rooms: {} }, { customModules: 'x' }, { discount: '5' }, { totalCost: NaN }, { schemaVersion: 'v1' }]) {
    assert.equal(c.inspectQuoteRecord(bad).reason, 'invalid-shape', JSON.stringify(bad));
  }
});

test('parsing never mutates the input and keeps unreadable payloads byte-for-byte', () => {
  const row = { id: 'r', client_id: 'c', quote_data: { id: 'q', schemaVersion: 7, unknownFuture: { a: [1, 2] } }, quote_number: 3 };
  const before = frozen(row);
  const parsed = c.parseQuoteRow(row);
  assert.equal(parsed.kind, 'unreadable');
  assert.equal(parsed.quote.reason, 'future-version');
  assert.equal(parsed.quote.raw, row.quote_data, 'same object, not a copy or a rewrite');
  assert.equal(parsed.quote.quoteNumber, '3');
  assert.deepEqual(row, before);
});

test('an old, incomplete quote payload loads with the historical defaults', () => {
  const parsed = c.parseQuoteRow({ id: 'r', client_id: 'c', quote_data: {}, created_at: '2025-03-04T10:00:00.000Z' });
  assert.equal(parsed.kind, 'quote');
  assert.equal(parsed.quote.id, 'r');
  assert.equal(parsed.quote.type, 'INTERNI');
  assert.deepEqual([parsed.quote.rooms, parsed.quote.customModules, parsed.quote.discount, parsed.quote.totalCost], [[], [], 0, 0]);
  assert.equal(parsed.quote.quoteNumber, undefined);
});

test('rows without a client are reported as orphans, never silently discarded', () => {
  const orphan = { id: 'q', client_id: null, quote_data: {} };
  const mapped = c.mapClientRows([{ id: 'c1' }, { name: 'senza id' }], [orphan, { id: 'q2', client_id: 'c1', quote_data: { schemaVersion: c.SUPPORTED_QUOTE_SCHEMA_VERSION + 1 } }, 'garbage']);
  assert.deepEqual(mapped.clients.map(x => x.info.id), ['c1']);
  assert.equal(mapped.clients[0].unreadableQuotes.length, 1);
  assert.deepEqual(mapped.invalidClients, [{ name: 'senza id' }]);
  assert.deepEqual(mapped.orphanQuotes, [orphan, 'garbage']);
});

test('client rows tolerate null columns, bad dates and non-string values', () => {
  const ok = c.parseClientRow({ id: 'c', name: null, phone: 123, created_at: 'not a date' }, () => 'NOW');
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.info.name, ok.info.phone, ok.info.createdAt, ok.info.pdfLanguage], ['', '123', 'NOW', 'it']);
  assert.equal(c.parseClientRow(null).ok, false);
  assert.equal(c.parseClientRow({ id: '' }).ok, false);
});

test('company settings: tolerated when old, flagged and write-protected when future or malformed', () => {
  assert.equal(c.checkCompanySettings(null).status, 'absent');
  const old = { name: 'Impresa', extraFromOldBuild: 1 };
  const ok = c.checkCompanySettings(old);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.value, old);
  const future = { name: 'X', schemaVersion: 9 };
  const f = c.checkCompanySettings(future);
  assert.equal(f.status, 'future-version');
  assert.equal(f.value, future);
  assert.equal(c.checkCompanySettings({ name: 5 }).status, 'invalid-shape');
  assert.equal(c.checkCompanySettings([]).status, 'invalid-shape');
  assert.equal(c.checkCompanySettings({ savedModules: {} }).status, 'invalid-shape');
  assert.equal(c.isSettingsWritable(ok), true);
  assert.equal(c.isSettingsWritable(f), false);
  assert.equal(c.isSettingsWritable(c.checkCompanySettings('x')), false);
});

test('outbox entries from a newer build are unsupported (kept), malformed ones are invalid', () => {
  assert.deepEqual(c.checkQueueEntry({ type: 'updateQuote', payload: {} }), { status: 'ok', type: 'updateQuote' });
  assert.equal(c.checkQueueEntry({ type: 'archiveQuote', payload: {} }).status, 'unsupported');
  assert.equal(c.checkQueueEntry({ type: 'updateQuote' }).status, 'invalid-shape');
  assert.equal(c.checkQueueEntry(undefined).status, 'invalid-shape');
});

test('rows need a non-empty string id', () => {
  assert.equal(c.hasRecordId({ id: 'a' }), true);
  for (const bad of [null, {}, { id: '' }, { id: 4 }, 'a']) assert.equal(c.hasRecordId(bad), false);
});

test('quotes whose client is missing or invalid, and quotes without any id, are returned as orphans', () => {
  const lost = { id: 'q-lost', client_id: 'gone', quote_data: { id: 'q-lost', schemaVersion: 2, rooms: [] } };
  const noId = { client_id: 'c1', quote_data: { schemaVersion: 2 } };
  const mapped = c.mapClientRows([{ id: 'c1' }], [lost, noId]);
  assert.equal(mapped.clients[0].quotes.length, 0);
  assert.equal(mapped.orphanQuotes.length, 2);
  assert.ok(mapped.orphanQuotes.includes(noId));
  assert.ok(mapped.orphanQuotes.some(q => q && q.id === 'q-lost'));
});
