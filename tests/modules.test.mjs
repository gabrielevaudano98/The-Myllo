import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmModule, findTemplateInstance, instantiateTemplate } from '../src/domain/modules.ts';

test('identical templates remain distinct and edits preserve their source', () => {
  const first = instantiateTemplate({ id: 'a', title: 'Same', content: 'Text' }, '1');
  const second = instantiateTemplate({ id: 'b', title: 'Same', content: 'Text' }, '2');
  const edited = { ...first, title: 'Edited' };
  const items = confirmModule([first, second], edited, false);
  assert.equal(findTemplateInstance(items, 'a')?.title, 'Edited');
  assert.equal(findTemplateInstance(items, 'b')?.id, '2');
});

test('legacy modules are never identified by ambiguous content', () => {
  const legacy = { id: 'old', title: 'Same', content: 'Text' };
  assert.equal(findTemplateInstance([legacy], 'a'), undefined);
});

test('drafts enter the list only upon confirmation', () => {
  const items = [];
  const draft = { id: 'new', title: 'Draft', content: 'Text' };
  assert.deepEqual(items, []);
  assert.deepEqual(confirmModule(items, draft, true), [draft]);
  assert.deepEqual(items, []);
});
