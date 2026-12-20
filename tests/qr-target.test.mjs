import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

async function load() {
  const out = await build({ entryPoints: [new URL('../src/domain/qrTarget.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm', logLevel: 'silent' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}

test('adds https when the protocol is missing and trims', async () => {
  const { resolveQrTarget } = await load();
  assert.deepEqual(resolveQrTarget('  example.it  '), { ok: true, url: 'https://example.it/' });
  assert.deepEqual(resolveQrTarget('http://example.it/a'), { ok: true, url: 'http://example.it/a' });
  assert.deepEqual(resolveQrTarget('https://example.it'), { ok: true, url: 'https://example.it/' });
  assert.equal(resolveQrTarget('example.it:8080/x').url, 'https://example.it:8080/x');
});

test('keeps long paths and queries', async () => {
  const { resolveQrTarget } = await load();
  const path = '/portfolio/' + 'a'.repeat(300) + '?x=1#y';
  assert.equal(resolveQrTarget('example.it' + path).url, 'https://example.it' + path);
});

test('rejects empty, spaces, other protocols and invalid hosts with a reason', async () => {
  const { resolveQrTarget } = await load();
  for (const [input, reason] of [['', 'empty'], ['   ', 'empty'], [undefined, 'empty'], ['my site.it', 'spaces'],
    ['javascript:alert(1)', 'protocol'], ['JavaScript://x%0Aalert(1)', 'protocol'], ['data:text/html,x', 'protocol'], ['ftp://example.it', 'protocol'],
    ['localhostless', 'invalid'], ['https://', 'invalid']]) {
    const result = resolveQrTarget(input);
    assert.equal(result.ok, false, String(input));
    assert.equal(result.reason, reason, String(input));
    assert.ok(result.message.length > 10);
  }
});

test('pdfService uses the helper, honours excludeQr, and the modal keeps fallback actions', async () => {
  const pdf = await readFile(new URL('../src/services/pdfService.ts', import.meta.url), 'utf8');
  assert.match(pdf, /resolveQrTarget\(settings\.website\)/);
  assert.match(pdf, /!options\?\.excludeQr/);
  assert.doesNotMatch(pdf, /toDataURL\(site/);
  const modal = await readFile(new URL('../src/components/PdfViewerModal.tsx', import.meta.url), 'utf8');
  assert.match(modal, /apri il PDF in una nuova scheda/);
  assert.match(modal, /<span>Stampa<\/span>/);
  assert.match(modal, /Stampa del visualizzatore/);
  assert.match(modal, /bloccato l’apertura/);
  assert.match(modal, /Torna al preventivo/);
  assert.doesNotMatch(modal, /onSendEmail\?\.\(\)[^;]*pdfDoc\.output/);
});
