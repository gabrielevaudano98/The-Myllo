import assert from 'node:assert/strict';
import test from 'node:test';
import { placeBefore } from '../src/domain/modules.ts';
import { itemsWithDraft } from '../src/domain/moduleEditor.ts';
import { blocksFrom } from '../src/domain/pageBlocks.ts';

const item = (id, patch = {}) => ({ id, title: id, content: '', ...patch });

test('a text dropped on the page takes that place in the list', () => {
  const items = [item('a'), item('b'), item('c', { place: 'end' })];
  const order = list => list.map(entry => `${entry.id}${entry.place === 'end' ? '*' : ''}`).join(' ');
  assert.equal(order(placeBefore(items, 'a', 'start', null)), 'b a c*');
  assert.equal(order(placeBefore(items, 'b', 'start', 'a')), 'b a c*');
  assert.equal(order(placeBefore(items, 'a', 'end', 'c')), 'b a* c*');
  assert.equal(order(placeBefore(items, 'c', 'start', 'b')), 'a c b');
  assert.equal(order(items), 'a b c*', 'the list is not changed');
});

test('the page shows the text that is being written, saved only on confirm', () => {
  const items = [item('a')];
  assert.equal(itemsWithDraft({ items, draft: null }), items);
  const draft = { instanceId: 'n', isNew: true, initialTitle: '', initialContent: '', title: ' ', content: '<p>Uno</p>', place: 'end' };
  assert.deepEqual(itemsWithDraft({ items, draft }).map(entry => [entry.id, entry.title, entry.place]), [['a', 'a', undefined], ['n', 'Nuovo testo', 'end']]);
  const changed = itemsWithDraft({ items, draft: { ...draft, instanceId: 'a', isNew: false, title: 'B', place: 'start' } });
  assert.deepEqual(changed.map(entry => [entry.id, entry.title]), [['a', 'B']]);
  assert.equal(items[0].title, 'a');
});

test('a part that goes on over the page becomes one piece per page', () => {
  const blocks = blocksFrom([
    { id: 'place:start', edge: 'end', page: 1, y: 50 },
    { id: 'text:a', edge: 'start', page: 1, y: 60 }, { id: 'text:a', edge: 'end', page: 1, y: 90 },
    { id: 'works', edge: 'start', page: 1, y: 100 }, { id: 'works', edge: 'end', page: 2, y: 80 },
  ]);
  assert.deepEqual(blocks.map(block => [block.id, block.page, block.last]), [['text:a', 1, true], ['works', 1, false], ['works', 2, true]]);
  assert.ok(blocks.every(block => block.bottom > block.top));
});
