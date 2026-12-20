import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { disposePdfHarness, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'poppler unavailable';
const client = { name: 'Cliente Sintetico Srl' };
const quote = { id: 'q', quoteNumber: 'T-1', date: '19/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0,
  workItems: [{ name: 'Voce', title: 'Dettaglio', price: 10, qty: 1, billing: 'fixed' }] };
const base = { name: 'Bottega Fresco', address: 'Via di Prova 1', city: 'Roma', email: 'info@example.test' };
const buf = await sharp({ create: { width: 120, height: 30, channels: 3, background: { r: 15, g: 74, b: 66 } } }).png().toBuffer();
const logo = { dataUrl: `data:image/png;base64,${buf.toString('base64')}`, width: 120, height: 30, mime: 'image/png' };

// No website in the fixtures, so the QR code never adds an image: every listed image is the logo (addImage in pdfService).
async function images(settings, t) {
  const pdf = await renderPdf({ quote, client, settings });
  t.after(pdf.dispose);
  const rows = execFileSync('pdfimages', ['-list', pdf.file]).toString().split('\n').filter(line => /^\s*\d+\s+\d+\s+image/.test(line));
  return { rows, pdf };
}

test('logo present: exactly one image is embedded with the logo pixels', { skip }, async t => {
  const { rows } = await images({ ...base, logo }, t);
  assert.equal(rows.length, 1);
  assert.match(rows[0], /\b120\s+30\b/);
});

test('logo absent, null or invalid: no image and the same text layout', { skip }, async t => {
  const reference = await images(base, t);
  assert.equal(reference.rows.length, 0);
  for (const settings of [{ ...base, logo: null }, { ...base, logo: { ...logo, dataUrl: 'data:image/svg+xml;base64,AAAA', mime: 'image/png' } }]) {
    const { rows, pdf } = await images(settings, t);
    assert.equal(rows.length, 0);
    assert.equal(pdf.text, reference.pdf.text);
  }
});

test('header text moves below the logo only when a logo is present', { skip }, async t => {
  const withLogo = await images({ ...base, logo }, t);
  const without = await images(base, t);
  const y = pdf => pdf.words[0].find(w => w.text === 'Bottega').yMin;
  assert.ok(y(withLogo.pdf) > y(without.pdf) + 10);
});
