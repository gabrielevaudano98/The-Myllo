import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { detectImageFormat, planPdfImage, jpegOrientation } from '../src/utils/pdfImageFormat.ts';

const url = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;
const px = { create: { width: 4, height: 3, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } };

test('detects real formats from magic bytes', async () => {
  const jpeg = await sharp(px).flatten({ background: '#fff' }).jpeg().toBuffer();
  const png = await sharp(px).png().toBuffer();
  const webp = await sharp(px).webp().toBuffer();
  const avif = await sharp(px).avif().toBuffer();
  assert.equal(detectImageFormat(jpeg), 'jpeg');
  assert.equal(detectImageFormat(png), 'png');
  assert.equal(detectImageFormat(webp), 'webp');
  assert.equal(detectImageFormat(avif), 'avif');
  assert.equal(detectImageFormat(Buffer.from('hello world, not an image')), 'unknown');
  assert.equal(detectImageFormat(new Uint8Array(0)), 'unknown');
});

test('plan: native formats pass through, WebP/AVIF convert, mime lies are ignored', async () => {
  const jpeg = await sharp(px).flatten({ background: '#fff' }).jpeg().toBuffer();
  const png = await sharp(px).png().toBuffer();
  const webp = await sharp(px).webp().toBuffer();
  const avif = await sharp(px).avif().toBuffer();
  assert.deepEqual([planPdfImage(url('image/jpeg', jpeg)).pdfFormat, planPdfImage(url('image/jpeg', jpeg)).convert], ['JPEG', false]);
  assert.equal(planPdfImage(url('image/png', png)).pdfFormat, 'PNG');
  const w = planPdfImage(url('image/webp', webp));
  assert.deepEqual([w.convert, w.target, w.flattenWhite], [true, 'JPEG', true]);
  assert.equal(planPdfImage(url('image/avif', avif)).convert, true);
  // declared JPEG but really WebP
  assert.equal(planPdfImage(url('image/jpeg', webp)).detected, 'webp');
  // declared PNG but really JPEG -> JPEG format string
  assert.equal(planPdfImage(url('image/png', jpeg)).pdfFormat, 'JPEG');
  const unknown = planPdfImage(url('image/jpeg', Buffer.from('garbage bytes here')));
  assert.equal(unknown.detected, 'unknown');
});

test('rotated JPEG (EXIF orientation) is re-encoded, upright one is not', async () => {
  const rotated = await sharp(px).flatten({ background: '#fff' }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  assert.equal(jpegOrientation(rotated), 6);
  const plan = planPdfImage(url('image/jpeg', rotated));
  assert.deepEqual([plan.convert, plan.pdfFormat, plan.orientation], [true, null, 6]);
  const upright = await sharp(px).flatten({ background: '#fff' }).jpeg().toBuffer();
  assert.equal(jpegOrientation(upright), 1);
});
