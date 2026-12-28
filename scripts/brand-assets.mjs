// Draws every raster icon and launch image of Myllo from one mark: web app, iOS app, Android app.
// Run `node scripts/brand-assets.mjs` after changing the mark and commit the result.
// Keep the shapes in step with public/mark.svg and src/components/Brand.tsx; the Android vector
// (android/app/src/main/res/drawable/ic_launcher_foreground.xml) is written here too.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BRAND = '#0f4a42';
const INK = '#fffefa', TINT = '#7fbfae', OCHRE = '#e7ae62';

/** iOS shows a launch image only when it matches the screen exactly: [width, height, ratio] in points. */
export const IPHONES = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2], [402, 874, 3],
  [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2],
];
export const IPADS = [[1032, 1376, 2], [1024, 1366, 2], [834, 1210, 2], [834, 1194, 2], [834, 1112, 2], [820, 1180, 2], [810, 1080, 2], [768, 1024, 2], [744, 1133, 2]];

/** One launch image per screen; iPads open in both orientations. */
export const launchImages = [...IPHONES.map(s => [...s, 'portrait']), ...IPADS.flatMap(s => [[...s, 'portrait'], [...s, 'landscape']])]
  .map(([w, h, ratio, orientation]) => {
    const [width, height] = (orientation === 'portrait' ? [w, h] : [h, w]).map(n => n * ratio);
    return {
      width, height, ratio, href: `/assets/splash/${width}x${height}.png`,
      media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: ${orientation})`,
    };
  });

const mark = `<rect width="47" height="47" rx="14" fill="${INK}"/><circle cx="76.5" cy="23.5" r="24" fill="${OCHRE}"/><rect y="53" width="47" height="47" rx="14" fill="${TINT}"/><rect x="53" y="53" width="47" height="47" rx="14" fill="${INK}"/>`;
/** The mark centred on the brand colour. `size` is its side in pixels; `radius` rounds the tile. */
function tile(width, height, size, radius = 0) {
  const k = size / 100;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" fill="${BRAND}"/><g transform="translate(${(width - size) / 2} ${(height - size) / 2}) scale(${k})">${mark}</g></svg>`);
}
async function write(path, svg, { opaque = true } = {}) {
  const file = resolve(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const image = sharp(svg);
  // Apple rejects app icons with an alpha channel.
  await (opaque ? image.flatten({ background: BRAND }).removeAlpha() : image).png({ compressionLevel: 9 }).toFile(file);
}

async function web() {
  for (const n of [192, 512]) {
    await write(`public/assets/icons/myllo-${n}.png`, tile(n, n, n * .56, n * .22), { opaque: false });
    // Android crops this one to its own shape: the mark stays inside the central 80% circle.
    await write(`public/assets/icons/myllo-maskable-${n}.png`, tile(n, n, n * .48));
  }
  await write('public/assets/icons/apple-touch-icon.png', tile(180, 180, 102));
  for (const { width, height, ratio, href } of launchImages) await write(`public${href}`, tile(width, height, 112 * ratio));
  const links = launchImages.map(i => `    <link rel="apple-touch-startup-image" media="${i.media}" href="${i.href}" />`).join('\n');
  const html = resolve(root, 'index.html');
  writeFileSync(html, readFileSync(html, 'utf8').replace(/(<!-- launch images[^\n]*-->\n)[\s\S]*?( *<!-- \/launch images -->)/, `$1${links}\n$2`));
}

async function ios() {
  const assets = 'ios/App/App/Assets.xcassets';
  await write(`${assets}/AppIcon.appiconset/AppIcon-512@2x.png`, tile(1024, 1024, 574));
  // Scaled to fill the screen: about a third of its size on an iPhone, half on an iPad.
  await write(`${assets}/Splash.imageset/splash.png`, tile(2732, 2732, 360));
}

async function android() {
  const res = 'android/app/src/main/res';
  // Android 7 only; from Android 8 the adaptive icon below is used.
  for (const [density, n] of Object.entries({ ldpi: 36, mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    await write(`${res}/mipmap-${density}/ic_launcher.png`, tile(n, n, n * .56, n * .2), { opaque: false });
    await write(`${res}/mipmap-${density}/ic_launcher_round.png`, tile(n, n, n * .5, n / 2), { opaque: false });
  }
  const box = (x, y) => `M${x + 14},${y}h19a14,14 0 0 1 14,14v19a14,14 0 0 1 -14,14h-19a14,14 0 0 1 -14,-14v-19a14,14 0 0 1 14,-14z`;
  const paths = [[box(0, 0), INK], ['M76.5,-0.5a24,24 0 1 1 0,48a24,24 0 1 1 0,-48z', OCHRE], [box(0, 53), TINT], [box(53, 53), INK]];
  // 108dp canvas, 46dp mark: inside the 66dp circle that no launcher shape crops.
  const vector = colour => `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/brand-assets.mjs: do not edit. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <group android:translateX="31" android:translateY="31" android:scaleX="0.46" android:scaleY="0.46">
${paths.map(([d, fill]) => `        <path android:fillColor="${colour ?? fill.toUpperCase()}" android:pathData="${d}" />`).join('\n')}
    </group>
</vector>
`;
  writeFileSync(resolve(root, `${res}/drawable/ic_launcher_foreground.xml`), vector());
  // Android 13 "themed icons" take only the shape and colour it themselves.
  writeFileSync(resolve(root, `${res}/drawable/ic_launcher_monochrome.xml`), vector('#FFFFFF'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await Promise.all([web(), ios(), android()]);
