import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { collectPrecache } from '../scripts/build-sw.mjs';
import { BRAND, launchImages } from '../scripts/brand-assets.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html');
const size = async path => { const { width, height, hasAlpha } = await sharp(new URL(`../${path}`, import.meta.url).pathname).metadata(); return { width, height, hasAlpha }; };

test('the installed app has PNG icons of the declared size, with a version Android can crop', async () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.background_color, BRAND);
  for (const icon of manifest.icons) {
    const { width, height } = await size(`public${icon.src}`);
    assert.equal(icon.sizes, `${width}x${height}`);
  }
  for (const purpose of ['any', 'maskable']) assert.deepEqual(manifest.icons.filter(i => i.purpose === purpose).map(i => i.sizes), ['192x192', '512x512']);
  assert.match(html, /rel="apple-touch-icon" href="\/assets\/icons\/apple-touch-icon\.png"/);
  assert.deepEqual(await size('public/assets/icons/apple-touch-icon.png'), { width: 180, height: 180, hasAlpha: false });
});

test('every iPhone and iPad launch image is linked, exists and matches its screen', async () => {
  for (const image of launchImages) {
    assert.ok(html.includes(`media="${image.media}" href="${image.href}"`), image.href);
    const { width, height } = await size(`public${image.href}`);
    assert.deepEqual([width, height], [image.width, image.height]);
  }
  const urls = collectPrecache({ 'index.html': { file: 'assets/a.js' } }, html);
  assert.ok(!urls.some(url => url.includes('/splash/')), 'not downloaded by every device');
  assert.ok(urls.includes('/assets/icons/apple-touch-icon.png'));
});

test('the opening screen needs no script and offers a way out', () => {
  const boot = html.slice(html.indexOf('<div id="root">'), html.indexOf('<script type="module"'));
  assert.match(boot, /aria-label="Myllo"/);
  assert.match(boot, /<a href="\/">Ricarica<\/a>/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'the CSP allows no inline script');
});

test('native apps: opaque iOS icon, launch screens in the brand colour', async () => {
  const assets = 'ios/App/App/Assets.xcassets';
  assert.deepEqual(await size(`${assets}/AppIcon.appiconset/AppIcon-512@2x.png`), { width: 1024, height: 1024, hasAlpha: false });
  for (const { filename } of JSON.parse(read(`${assets}/Splash.imageset/Contents.json`)).images) assert.ok(existsSync(new URL(`../${assets}/Splash.imageset/${filename}`, import.meta.url)));
  assert.match(read('android/app/src/main/res/values/ic_launcher_background.xml'), new RegExp(BRAND, 'i'));
  assert.match(read('capacitor.config.ts'), new RegExp(`backgroundColor: '${BRAND}'`));
});
