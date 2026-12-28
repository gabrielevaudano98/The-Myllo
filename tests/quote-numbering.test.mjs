// Impostazioni › Numerazione (0019): codes, restart, validation and the Data API adapter. The server side is
// proven by database/tests/0019_quote_numbering.sql; the shared cases also run there (verify-migrations.sh).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build } from 'esbuild';
import { fileSafeCode, formatQuoteCode, italianDay, nextRestart, numberingErrors, restartOptions, withLayout } from '../src/domain/quoteNumbering.ts';
import { renderQuoteEmail } from '../api/_lib/emailTemplates.ts';

const plain = { prefix: '', layout: 'number', separator: '/', digits: 1, restart: 'never', next: 16 };

test('codes are written as on the server', () => {
  for (const { code, number, day, ...format } of JSON.parse(readFileSync(new URL('./fixtures/quote-codes.json', import.meta.url), 'utf8'))) {
    assert.equal(formatQuoteCode(format, number, day), code);
  }
});

test('starting again needs the year or the month in the code', () => {
  assert.deepEqual(restartOptions('number'), ['never']);
  assert.deepEqual(restartOptions('number_year'), ['never', 'year']);
  assert.equal(withLayout(plain, 'year_number').restart, 'year');
  assert.equal(withLayout({ ...plain, layout: 'year_number' }, 'number_year').restart, 'never', 'a choice already made is kept');
  assert.equal(withLayout({ ...plain, layout: 'year_month_number', restart: 'month' }, 'year_number').restart, 'year');
  assert.equal(withLayout({ ...plain, layout: 'year_number', restart: 'year' }, 'number').restart, 'never');
});

test('the preview tells when the count starts again', () => {
  const value = { ...plain, layout: 'year_month_number' };
  assert.equal(nextRestart(value, '2026-12-28'), null);
  assert.deepEqual(nextRestart({ ...value, restart: 'year' }, '2026-03-28'), { date: '2027-01-01', code: '2027/01-1' });
  assert.deepEqual(nextRestart({ ...value, restart: 'month' }, '2026-09-30'), { date: '2026-10-01', code: '2026/10-1' });
  assert.deepEqual(nextRestart({ ...value, restart: 'month' }, '2026-12-28'), { date: '2027-01-01', code: '2027/01-1' });
});

test('the day is the Italian one', () => {
  assert.equal(italianDay(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(italianDay(new Date('2026-07-31T22:30:00Z')), '2026-08-01');
});

test('starting number and text', () => {
  const errors = (prefix, next = 1) => Object.keys(numberingErrors({ prefix, next }));
  for (const good of ['', 'PREV-', 'N° ', 'a.b/c_d']) assert.deepEqual(errors(good), [], good);
  for (const bad of ['=1+1', '-x', 'è', 'A<b>', 'ABCDEFGHIJKLM']) assert.deepEqual(errors(bad), ['prefix'], bad);
  for (const bad of [0, -1, 1.5, Number.NaN, 1e9]) assert.deepEqual(errors('', bad), ['next'], String(bad));
});

test('a code never breaks a file name, and the longest one reaches the email whole', () => {
  assert.equal(fileSafeCode('PREV/2026/12-15'), 'PREV-2026-12-15');
  const code = 'ABCDEFGHIJ/-2026/12-999999999';
  assert.ok(renderQuoteEmail({ brand: {}, clientName: 'A', quoteNumber: code }).subject.includes(code));
});

test('adapter: the number travels only when chosen; a used one names the first free', async () => {
  const built = await build({
    stdin: { contents: "export * from '../src/services/remote/quoteNumbering.ts';", resolveDir: new URL('.', import.meta.url).pathname, loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error',
    plugins: [{ name: 'fake-client', setup(b) {
      b.onResolve({ filter: /neon\/client$/ }, () => ({ path: 'client', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const dataApi = {};', loader: 'js' }));
    } }],
  });
  const { createNumberingApi, isNumberingUnavailable } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
  const calls = [];
  let answer = { data: plain, error: null };
  const api = createNumberingApi({ rpc: async (fn, args) => { calls.push([fn, args]); return answer; } });
  assert.deepEqual(await api.read('w'), plain);
  await api.save('w', plain, false);
  await api.save('w', plain, true);
  assert.deepEqual(calls.map(([fn, args]) => [fn, args.p_next]), [['myllo_quote_numbering', undefined], ['myllo_set_quote_numbering', null], ['myllo_set_quote_numbering', 16]]);
  answer = { data: null, error: { code: 'MY409', details: '23' } };
  await assert.rejects(api.save('w', plain, true), error => error.free === 23);
  answer = { data: null, error: { code: 'PGRST202' } };
  await assert.rejects(api.read('w'), isNumberingUnavailable);
  answer = { data: {}, error: null };
  await assert.rejects(api.read('w'), /NUMBERING_INVALID_ANSWER/);
});
