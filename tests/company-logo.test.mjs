import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {
  LOGO_MAX_BYTES, LOGO_MAX_HEIGHT, LOGO_MAX_WIDTH, base64Bytes, checkLogoSource, fitWithin, isValidLogo, logoError, logoPdfSize, logoPixelSize,
} from '../src/domain/companyLogo.ts';
import { applyEdits, pruneEdits } from '../src/domain/settingsDraft.ts';

const px = { create: { width: 8, height: 4, channels: 3, background: { r: 15, g: 74, b: 66 } } };
const png = async () => (await sharp(px).png().toBuffer());
const jpeg = async () => (await sharp(px).jpeg().toBuffer());
const url = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;
const logo = async (patch = {}) => ({ dataUrl: url('image/png', await png()), width: 8, height: 4, mime: 'image/png', ...patch });

test('accepts real PNG and JPEG data URLs', async () => {
  assert.equal(isValidLogo(await logo()), true);
  assert.equal(isValidLogo({ dataUrl: url('image/jpeg', await jpeg()), width: 8, height: 4, mime: 'image/jpeg' }), true);
  assert.equal(logoError(null), undefined);
  assert.equal(logoError(undefined), undefined);
});

test('rejects SVG, other formats, mismatched mime, wrong magic bytes and non data URLs', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.equal(isValidLogo(await logo({ dataUrl: url('image/svg+xml', svg) })), false);
  assert.equal(isValidLogo(await logo({ dataUrl: url('image/webp', await sharp(px).webp().toBuffer()) })), false);
  assert.equal(isValidLogo(await logo({ mime: 'image/jpeg' })), false, 'png bytes declared as jpeg');
  assert.equal(isValidLogo(await logo({ dataUrl: url('image/png', Buffer.from('not an image at all')) })), false);
  assert.equal(isValidLogo(await logo({ dataUrl: 'https://example.test/logo.png' })), false);
  assert.equal(isValidLogo({ ...(await logo()), mime: 'image/svg+xml' }), false);
  for (const bad of [null, undefined, 'x', 3, {}, []]) assert.equal(isValidLogo(bad), false);
  assert.match(logoError(await logo({ dataUrl: 'javascript:alert(1)' })), /non è valido/);
});

test('size limit: about 200 KB of decoded data', async () => {
  assert.equal(base64Bytes('QUJD'), 3);
  assert.equal(base64Bytes('QUI='), 2);
  assert.equal(base64Bytes('QQ=='), 1);
  const header = await png();
  const pad = n => Buffer.concat([header, Buffer.alloc(n)]);
  assert.equal(isValidLogo(await logo({ dataUrl: url('image/png', pad(LOGO_MAX_BYTES - header.length)) })), true);
  assert.equal(isValidLogo(await logo({ dataUrl: url('image/png', pad(LOGO_MAX_BYTES - header.length + 10)) })), false);
});

test('dimensions must be positive integers within 600x240', async () => {
  assert.equal(isValidLogo(await logo({ width: LOGO_MAX_WIDTH, height: LOGO_MAX_HEIGHT })), true);
  for (const patch of [{ width: LOGO_MAX_WIDTH + 1 }, { height: LOGO_MAX_HEIGHT + 1 }, { width: 0 }, { height: -1 }, { width: 1.5 }, { width: '8' }]) {
    assert.equal(isValidLogo(await logo(patch)), false, JSON.stringify(patch));
  }
});

test('source file check happens before decoding', () => {
  assert.equal(checkLogoSource({ type: 'image/png', size: 1000 }), null);
  assert.equal(checkLogoSource({ type: 'image/jpeg', size: 1000 }), null);
  assert.equal(checkLogoSource({ type: 'image/svg+xml', size: 10 }), 'format');
  assert.equal(checkLogoSource({ type: 'image/gif', size: 10 }), 'format');
  assert.equal(checkLogoSource({ type: '', size: 10 }), 'format');
  assert.equal(checkLogoSource({ type: 'image/png', size: 50 * 1024 * 1024 }), 'too-large');
});

test('aspect fit math', () => {
  assert.deepEqual(fitWithin(1200, 480, 600, 240), { width: 600, height: 240 });
  assert.deepEqual(fitWithin(1200, 1200, 600, 240), { width: 240, height: 240 });
  assert.deepEqual(fitWithin(100, 50, 600, 240), { width: 100, height: 50 }, 'no upscaling by default');
  assert.deepEqual(fitWithin(100, 50, 40, 16, true), { width: 32, height: 16 });
  assert.deepEqual(fitWithin(0, 50, 40, 16), { width: 0, height: 0 });
  assert.deepEqual(logoPixelSize(3000, 1000), { width: 600, height: 200 });
  assert.deepEqual(logoPixelSize(3000, 1000, .5), { width: 300, height: 100 });
  assert.deepEqual(logoPixelSize(10, 10), { width: 10, height: 10 });
  const pdf = logoPdfSize({ width: 600, height: 100 });
  assert.equal(pdf.width, 40);
  assert.ok(Math.abs(pdf.height - 40 / 6) < 1e-9);
  const tall = logoPdfSize({ width: 100, height: 400 });
  assert.equal(tall.height, 16);
  assert.equal(tall.width, 4);
});

test('settings draft tracks logo by content, null removes it', async () => {
  const base = { name: 'A', address: '', city: '', vat: '', cf: '', email: '', phone: '', website: '', disclaimer: '' };
  const l = await logo();
  assert.deepEqual(pruneEdits(base, { logo: null }), {}, 'no logo vs removed = unchanged');
  assert.deepEqual(pruneEdits(base, { logo: l }), { logo: l });
  assert.deepEqual(pruneEdits({ ...base, logo: l }, { logo: { ...l } }), {}, 'same content is not dirty');
  assert.deepEqual(pruneEdits({ ...base, logo: l }, { logo: null }), { logo: null });
  assert.equal(applyEdits({ ...base, logo: l }, { logo: null }).logo, null);
  assert.deepEqual(applyEdits(base, { logo: l }).logo, l);
});
