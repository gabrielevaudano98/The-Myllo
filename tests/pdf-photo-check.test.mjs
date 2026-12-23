// Before a PDF is created without asking (#134): missing or unreadable photos still need a confirmation (#81).
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { contents: "export * from './src/services/pdfPhotoCheck.ts';", resolveDir: new URL('..', import.meta.url).pathname, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'fake-images', setup(b) {
    b.onResolve({ filter: /\/helpers$/ }, () => ({ path: 'helpers', namespace: 'fake' }));
    b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: "export const loadImage = async url => url.includes('broken') ? null : { width: 4, height: 3 };" }));
  } }],
});
const { hasUnprintablePhotos, photosKey } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const good = 'data:image/png;base64,AAAA';
const quote = urls => ({ type: 'GENERICA', rooms: [], renderingPhotos: urls.map((dataUrl, i) => ({ id: String(i), dataUrl, description: '' })) });

test('no photos or readable photos: nothing to ask', async () => {
  assert.equal(await hasUnprintablePhotos(quote([])), false);
  assert.equal(await hasUnprintablePhotos(quote([good])), false);
  assert.equal(photosKey(quote([])), '');
});

test('a missing or broken photo asks for confirmation', async () => {
  assert.equal(await hasUnprintablePhotos(quote([good, 'data:image/png;base64,broken'])), true);
  assert.equal(await hasUnprintablePhotos(quote([''])), true);
});

test('the photo key changes when a photo is added, so remembered choices are asked again', () => {
  assert.notEqual(photosKey(quote([good])), photosKey(quote([good, good])));
  assert.equal(photosKey(quote([good])), photosKey(quote([good])));
});
