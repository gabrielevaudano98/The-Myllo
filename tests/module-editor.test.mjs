import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialModuleEditor, moduleEditorReducer as reduce, isDraftDirty, canConfirmDraft, normalizedModuleContent,
} from '../src/domain/moduleEditor.ts';

const existing = [
  { id: 'i1', templateId: 'tpl', title: 'Clausola', content: '<p>Testo</p>' },
  { id: 'i2', title: 'Libero', content: '<p>Libero</p>' },
];
const run = (state, ...actions) => actions.reduce(reduce, state);

test('New → Annulla leaves the document unchanged, with no placeholder', () => {
  const start = initialModuleEditor(existing);
  const state = run(start, { type: 'startNew', id: 'n1' }, { type: 'title', value: 'Bozza' }, { type: 'cancel' });
  assert.deepEqual(state.items, existing);
  assert.equal(state.draft, null);
  assert.equal(state.focus, 'new');
  assert.ok(!state.items.some(item => /Nuovo modulo/i.test(item.title || '')));
  // Reopen: the document as saved is the same as before.
  assert.deepEqual(initialModuleEditor(JSON.parse(JSON.stringify(state.items))).items, existing);
});

test('a new draft starts empty and clean; it is never part of the items until confirmed', () => {
  const state = run(initialModuleEditor([]), { type: 'startNew', id: 'n1' });
  assert.deepEqual(state.items, []);
  assert.equal(isDraftDirty(state.draft), false);
  assert.equal(canConfirmDraft(state.draft), false);
  assert.equal(run(state, { type: 'confirm' }), state, 'cannot confirm without a title');
  const typed = run(state, { type: 'content', value: '<p>Testo</p>' });
  assert.equal(isDraftDirty(typed.draft), true);
  assert.deepEqual(typed.items, []);
});

test('confirm inserts exactly one instance, a double confirm does not duplicate, focus goes to it', () => {
  const ready = run(initialModuleEditor(existing), { type: 'startNew', id: 'n1' }, { type: 'title', value: '  Nuovo  ' }, { type: 'content', value: '<p>A</p>' });
  const once = reduce(ready, { type: 'confirm' });
  const twice = reduce(once, { type: 'confirm' });
  assert.equal(twice, once);
  assert.deepEqual(once.items.map(item => item.id), ['i1', 'i2', 'n1']);
  assert.deepEqual(once.items[2], { id: 'n1', title: 'Nuovo', content: '<p>A</p>' });
  assert.deepEqual(once.focus, { instanceId: 'n1' });
});

test('Annulla / X restore the initial value of an existing module', () => {
  const state = run(initialModuleEditor(existing), { type: 'startEdit', id: 'i1' }, { type: 'title', value: 'Altro' }, { type: 'content', value: '<p>Altro</p>' });
  assert.equal(isDraftDirty(state.draft), true);
  assert.deepEqual(state.items, existing, 'typing does not touch the document');
  const cancelled = reduce(state, { type: 'cancel' });
  assert.deepEqual(cancelled.items, existing);
  assert.deepEqual(cancelled.focus, { instanceId: 'i1' });
  const reopened = reduce(cancelled, { type: 'startEdit', id: 'i1' });
  assert.equal(reopened.draft.title, 'Clausola');
  assert.equal(reopened.draft.content, '<p>Testo</p>');
});

test('confirming an edit replaces only that instance, flags the local edit and keeps the origin', () => {
  const state = run(initialModuleEditor(existing), { type: 'startEdit', id: 'i1' }, { type: 'content', value: '<p>Nuovo testo</p>' }, { type: 'confirm' });
  assert.deepEqual(state.items[0], { id: 'i1', templateId: 'tpl', title: 'Clausola', content: '<p>Nuovo testo</p>', edited: true });
  assert.deepEqual(state.items[1], existing[1]);
  const start = initialModuleEditor(existing);
  const unchanged = run(start, { type: 'startEdit', id: 'i2' }, { type: 'confirm' });
  assert.equal(unchanged.items, start.items, 'confirming without changes does not rewrite the document');
  assert.equal(unchanged.items[1].edited, undefined, 'no change, no edit flag');
});

test('while a draft is open the list cannot change underneath it and another editor cannot open', () => {
  const state = run(initialModuleEditor(existing), { type: 'startEdit', id: 'i1' }, { type: 'title', value: 'In corso' });
  assert.equal(reduce(state, { type: 'setItems', items: [] }), state);
  assert.equal(reduce(state, { type: 'startNew', id: 'x' }), state);
  assert.equal(reduce(state, { type: 'startEdit', id: 'i2' }), state);
  assert.equal(state.draft.title, 'In corso', 'text is kept until the professional chooses');
});

test('empty rich-text placeholders are not changes', () => {
  assert.equal(normalizedModuleContent('<p><br></p>'), '');
  assert.equal(normalizedModuleContent('<p></p><div>&nbsp;</div>'), '');
  assert.equal(normalizedModuleContent('<p>x</p>'), '<p>x</p>');
  const draft = { instanceId: 'n', isNew: true, initialTitle: '', initialContent: '', title: '', content: '<p><br></p>' };
  assert.equal(isDraftDirty(draft), false);
  assert.equal(isDraftDirty(null), false);
});
