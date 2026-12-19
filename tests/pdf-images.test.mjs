import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const data = 'data:image/png;base64,iVBORw0KGgo=';
const room = (id, photos) => ({ id, name: `Stanza ${id}`, referencePhotos: photos.map(p => ({ id: p, name: p, dataUrl: p.startsWith('m') ? '' : data })) });

test('selection, order and counts for photos in two rooms (#118, #81)', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'myllo-pdfimg-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const out = join(temp, 'm.cjs');
  await build({ entryPoints: [new URL('../src/domain/pdfImages.ts', import.meta.url).pathname], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' });
  const m = require(out);
  const quote = { type: 'INTERNI', rooms: [room('A', ['a1', 'a2']), room('B', ['b1'])], renderingPhotos: [] };
  const items = m.buildPdfImageItems(quote);
  assert.deepEqual(items.map(i => i.key), ['room:A:a1', 'room:A:a2', 'room:B:b1']);

  // Exclude the second, invert the others.
  let order = m.moveKey(items, [], 'room:B:b1', -1);
  order = m.moveKey(items, order, 'room:B:b1', -1);
  const choice = { order, excluded: new Set(['room:A:a2']) };
  assert.deepEqual(m.resolveSelection(items, choice).entries.map(e => e.key), ['room:B:b1', 'room:A:a1']);
  assert.equal(items.length, 3, 'excluding never removes source photos');
  assert.deepEqual(m.moveKey(items, [], 'room:A:a1', -1), items.map(i => i.key));

  // Missing (metadata only) and unreadable photos are counted and never printed.
  const broken = m.buildPdfImageItems({ type: 'INTERNI', rooms: [room('A', ['a1', 'm2', 'a3'])], renderingPhotos: [] });
  const c = { order: [], excluded: new Set(), unreadable: new Set(['room:A:a3']) };
  assert.equal(m.problemCount(broken, c), 2);
  assert.deepEqual(m.countByGroup(broken, c)[0], { groupId: 'room:A', label: 'Stanza A', available: 2, excluded: 0, missing: 1, unreadable: 1, included: 1 });
  assert.deepEqual(m.resolveSelection(broken, c).entries.map(e => e.key), ['room:A:a1']);
  assert.deepEqual(m.resolveSelection(m.buildPdfImageItems({ type: 'INTERNI', rooms: [], renderingPhotos: [] }), c).entries, []);
});
