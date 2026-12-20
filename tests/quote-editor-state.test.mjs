import assert from 'node:assert/strict';
import test from 'node:test';
import { createLatestWriter, reconcileIncoming, upsertRoom } from '../src/domain/quoteEditorState.ts';
import { commitLocal, roomSavedMessage, toSaveOutcome } from '../src/domain/saveOutcome.ts';
import { applyPhotoCommand, checkPhotoFile, uploadSummary } from '../src/domain/photoCommands.ts';
import { totals } from '../src/domain/quote.ts';

const room = (id, price = 8, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Idropittura',
  paintCostPerSqm: price, dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 28, areaCeiling: 12, totalArea: 40,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price }], ...patch,
});
const quote = (patch = {}) => ({ id: 'q', type: 'INTERNI', date: '01/01/2026', rooms: [], totalCost: 0, discount: 0, ...patch });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('upsertRoom adds a new room and replaces an existing one by id, with totals', () => {
  const one = upsertRoom(quote(), room('a'));
  assert.deepEqual(one.rooms.map(r => r.id), ['a']);
  assert.equal(one.totalCost, totals(one).totalCost);
  const two = upsertRoom(one, room('b'));
  const edited = upsertRoom(two, room('a', 10, { name: 'Cucina' }));
  assert.deepEqual(edited.rooms.map(r => r.name), ['Cucina', 'Ambiente b']);
  assert.ok(edited.totalCost > two.totalCost);
});

test('room save keeps a discount and notes edited just before', () => {
  const local = quote({ rooms: [room('a')], discount: 20, notes: 'Nota appena scritta' });
  const next = upsertRoom(local, room('b'));
  assert.equal(next.discount, 20);
  assert.equal(next.notes, 'Nota appena scritta');
  assert.equal(next.totalCost, totals({ ...local, rooms: [room('a'), room('b')] }).totalCost);
});

test('an older acknowledgement never rolls back unsaved local edits', () => {
  const local = quote({ rooms: [room('a'), room('b')], discount: 5, notes: 'nuove' });
  const ack = quote({ rooms: [room('a')], discount: 0, quoteNumber: '7' });
  const kept = reconcileIncoming(local, ack, true);
  assert.deepEqual(kept.rooms.map(r => r.id), ['a', 'b']);
  assert.equal(kept.notes, 'nuove');
  assert.equal(kept.discount, 5);
  assert.equal(kept.quoteNumber, '7');
  assert.deepEqual(reconcileIncoming(local, ack, false).rooms.map(r => r.id), ['a']);
});

test('two fast edits: the writer stores the latest content and reports one final status', async () => {
  const stored = [];
  const gates = [];
  const statuses = [];
  const writer = createLatestWriter(async value => { const gate = deferred(); gates.push(gate); await gate.promise; stored.push(value); return true; }, s => statuses.push(s));
  const first = writer.write({ items: ['a'] });
  await tick();
  const second = writer.write({ items: ['a', 'b'] });
  const third = writer.write({ items: ['a', 'b'], notes: 'x' });
  assert.equal(writer.pending, true);
  gates[0].resolve();
  assert.equal(await first, true);
  assert.equal(writer.pending, true, 'newest write still pending after the first acknowledgement');
  await tick();
  assert.equal(gates.length, 2, 'the superseded second write is skipped');
  gates[1].resolve();
  assert.equal(await second, true);
  assert.equal(await third, true);
  assert.deepEqual(stored, [{ items: ['a'] }, { items: ['a', 'b'], notes: 'x' }]);
  assert.equal(writer.pending, false);
  assert.equal(statuses.at(-1), 'ready');
});

test('a rejected write leaves the writer failed until a retry succeeds', async () => {
  let fail = true;
  const writer = createLatestWriter(async () => { if (fail) throw new Error('IDB'); return true; });
  assert.equal(await writer.write(1), false);
  assert.equal(writer.failed, true);
  assert.equal(writer.unsaved, true);
  fail = false;
  assert.equal(await writer.write(2), true);
  assert.equal(writer.unsaved, false);
  assert.equal(await writer.write(3, () => false), false, 'a custom persist can report failure');
});

test('save outcome: only an explicit success is saved; offline means sync pending', async () => {
  assert.deepEqual(await commitLocal(async () => true, true), { ok: true, syncPending: false });
  assert.deepEqual(await commitLocal(async () => true, false), { ok: true, syncPending: true });
  assert.equal((await commitLocal(async () => false, true)).ok, false);
  assert.equal((await commitLocal(async () => { throw new Error('quota'); }, true)).ok, false);
  assert.equal(toSaveOutcome(undefined, true).ok, false, 'void is not a success');
  assert.equal(toSaveOutcome({ ok: false, message: 'm' }, true).message, 'm');
  assert.match(roomSavedMessage({ ok: true, syncPending: true }), /sincronizzata quando torni online/);
  assert.equal(roomSavedMessage({ ok: true, syncPending: false }), 'Stanza salvata sul dispositivo.');
});

test('photo commands patch the current list by id and never resurrect removed photos', () => {
  const p = (id, description = '') => ({ id, dataUrl: `data:image/png;base64,${id}`, description });
  // Two uploads in flight; meanwhile a caption changes and a photo is removed.
  let photos = [p('old1'), p('old2')];
  const removed = new Set();
  photos = applyPhotoCommand(photos, { type: 'caption', id: 'old1', description: 'Facciata' }, removed);
  removed.add('old2');
  photos = applyPhotoCommand(photos, { type: 'remove', id: 'old2' }, removed);
  // Completions arrive in reverse order.
  photos = applyPhotoCommand(photos, { type: 'add', photos: [p('second')] }, removed);
  photos = applyPhotoCommand(photos, { type: 'add', photos: [p('first'), p('old2')] }, removed);
  assert.deepEqual(photos.map(x => x.id), ['old1', 'second', 'first']);
  assert.equal(photos[0].description, 'Facciata');
  // Commands on missing ids do nothing and keep identity.
  assert.equal(applyPhotoCommand(photos, { type: 'caption', id: 'old2', description: 'x' }, removed), photos);
  assert.equal(applyPhotoCommand(photos, { type: 'remove', id: 'zzz' }, removed), photos);
});

test('upload outcome per file, never success without a valid image', () => {
  assert.equal(checkPhotoFile({ type: 'application/pdf', size: 10 }), 'not-image');
  assert.equal(checkPhotoFile({ type: 'image/png', size: 9 * 1024 * 1024 }), 'too-large');
  assert.equal(checkPhotoFile({ type: 'image/jpeg', size: 10 }), 'ok');
  const none = uploadSummary([{ name: 'a.pdf', result: 'not-image' }, { name: 'b.jpg', result: 'failed' }]);
  assert.equal(none.tone, 'error');
  assert.match(none.message, /Nessuna immagine caricata/);
  assert.match(none.message, /«a\.pdf» non è un’immagine/);
  const partial = uploadSummary([{ name: 'a.jpg', result: 'added' }, { name: 'big.png', result: 'too-large' }]);
  assert.equal(partial.tone, 'partial');
  assert.match(partial.message, /1 immagine caricata\. Non caricato: «big\.png» supera 8 MB/);
  assert.equal(uploadSummary([{ name: 'a', result: 'added' }, { name: 'b', result: 'added' }]).message, '2 immagini caricate e ottimizzate.');
  assert.equal(uploadSummary([{ name: 'a', result: 'discarded' }]).tone, 'error');
  assert.equal(uploadSummary([]).tone, 'error');
});
