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

/* #87 — destination of reusable modules, independent of the template ID */
import {
  ALL_QUOTE_TYPES, isModuleCompatible, templatesForQuote, toggleModuleDestination, isDestinationSelected,
  moduleDestinationLabel, moduleQuoteTypes, planTemplateToggle, toggleTemplate, duplicateInstance, removeInstance,
  isTemplateSelected, templateInstances, moveInstance, canMoveInstance,
} from '../src/domain/modules.ts';

const TYPES = ['INTERNI', 'ESTERNI', 'GENERICA'];
const ids = list => list.map(item => item.id);

test('compatibility ignores the template ID: system, custom and historical modules follow Settings', () => {
  const origins = ['myllo-1', 'myllo-esterni', 'abc12', 'f3b1c2d4-0000-4000-8000-000000000000', '9'];
  const choices = [
    { appliesTo: ['INTERNI'], expected: ['INTERNI'] },
    { appliesTo: ['INTERNI', 'GENERICA'], expected: ['INTERNI', 'GENERICA'] },
    { appliesTo: [], expected: TYPES },
    { appliesTo: undefined, expected: TYPES },
    { appliesTo: TYPES, expected: TYPES },
  ];
  for (const id of origins) for (const { appliesTo, expected } of choices) for (const type of TYPES) {
    const module = { id, title: 'Clausola', content: '<p>Testo</p>', appliesTo };
    assert.equal(isModuleCompatible(module, type), expected.includes(type), `${id} ${JSON.stringify(appliesTo)} on ${type}`);
  }
  // The exact repro of the issue: an INTERNI-only module never reaches an ESTERNI quote.
  assert.equal(isModuleCompatible({ id: 'abc12', content: '', appliesTo: ['INTERNI'] }, 'ESTERNI'), false);
  assert.equal(isModuleCompatible({ id: 'myllo-1', content: '', appliesTo: ['INTERNI'] }, 'ESTERNI'), false);
});

test('historical destinations are normalized and unreadable values never hide a module', () => {
  assert.deepEqual(moduleQuoteTypes({ appliesTo: ['interni', ' Esterni ', 'interni'] }), ['INTERNI', 'ESTERNI']);
  assert.deepEqual(moduleQuoteTypes({ appliesTo: 'GENERICA' }), ['GENERICA']);
  assert.deepEqual(moduleQuoteTypes({ appliesTo: ['unknown', 3, null] }), []);
  assert.equal(isModuleCompatible({ appliesTo: ['ESTERNI'] }, undefined), true, 'quote without readable type');
  assert.equal(isModuleCompatible({ appliesTo: ['ESTERNI'] }, 'esterni'), true);
});

test('quote-type matrix offers only compatible templates and keeps those already in the document', () => {
  const templates = [
    { id: 'myllo-protezioni', title: 'Sistema interni', content: '', appliesTo: ['INTERNI'] },
    { id: 'myllo-esterni', title: 'Sistema esterni', content: '', appliesTo: ['ESTERNI'] },
    { id: 'custom-1', title: 'Personale multiplo', content: '', appliesTo: ['ESTERNI', 'GENERICA'] },
    { id: 'legacy', title: 'Storico', content: '' },
  ];
  assert.deepEqual(ids(templatesForQuote(templates, { type: 'INTERNI' })), ['myllo-protezioni', 'legacy']);
  assert.deepEqual(ids(templatesForQuote(templates, { type: 'ESTERNI' })), ['myllo-esterni', 'custom-1', 'legacy']);
  assert.deepEqual(ids(templatesForQuote(templates, { type: 'GENERICA' })), ['custom-1', 'legacy']);
  // An instance inserted before the destination changed stays in the document and its origin stays visible.
  const quote = { type: 'ESTERNI', customModules: [{ id: 'i1', templateId: 'myllo-protezioni', title: 'Sistema interni', content: '<p>x</p>' }] };
  const reopened = JSON.parse(JSON.stringify(quote));
  assert.deepEqual(ids(templatesForQuote(templates, reopened)), ['myllo-protezioni', 'myllo-esterni', 'custom-1', 'legacy']);
  assert.deepEqual(reopened.customModules, quote.customModules);
  assert.deepEqual(templatesForQuote(undefined, { type: 'INTERNI' }), []);
});

test('"Tutti i tipi" is an explicit choice in Settings', () => {
  let value = [];
  assert.equal(isDestinationSelected(value, ALL_QUOTE_TYPES), true);
  value = toggleModuleDestination(value, 'ESTERNI');
  assert.deepEqual(value, ['ESTERNI']);
  assert.equal(isDestinationSelected(value, ALL_QUOTE_TYPES), false);
  value = toggleModuleDestination(value, 'INTERNI');
  assert.deepEqual(value, ['INTERNI', 'ESTERNI']);
  assert.equal(moduleDestinationLabel({ appliesTo: value }), 'Interni · Esterni');
  assert.deepEqual(toggleModuleDestination(value, ALL_QUOTE_TYPES), []);
  assert.deepEqual(toggleModuleDestination(value, 'GENERICA'), [], 'all three types collapse to Tutti i tipi');
  assert.deepEqual(toggleModuleDestination(['ESTERNI'], 'ESTERNI'), []);
  assert.equal(moduleDestinationLabel({}), 'Tutti i tipi');
});

/* #89 — clause identity by origin and instance, never by text */
test('two instances with identical text from different templates: one toggle removes only its own', () => {
  const a = { id: 'tpl-a', title: 'Uguale', content: '<p>Uguale</p>' };
  const b = { id: 'tpl-b', title: 'Uguale', content: '<p>Uguale</p>' };
  let items = toggleTemplate([], a, 'i1');
  items = toggleTemplate(items, b, 'i2');
  assert.deepEqual(ids(items), ['i1', 'i2']);
  assert.equal(isTemplateSelected(items, 'tpl-a'), true);
  items = toggleTemplate(items, a, 'unused');
  assert.deepEqual(ids(items), ['i2']);
  assert.equal(isTemplateSelected(items, 'tpl-a'), false);
  assert.equal(isTemplateSelected(items, 'tpl-b'), true);
});

test('instances are copies: editing, updating or deleting the origin template leaves the document unchanged', () => {
  const template = { id: 'tpl', title: 'Origine', content: '<p>Origine</p>' };
  const first = instantiateTemplate(template, 'i1');
  const items = confirmModule([first], { ...first, content: '<p>Modificato</p>', edited: true }, false);
  template.title = 'Cambiato'; template.content = '<p>Cambiato</p>';
  assert.deepEqual(items, [{ id: 'i1', templateId: 'tpl', title: 'Origine', content: '<p>Modificato</p>', edited: true }]);
  const remaining = templatesForQuote([], { type: 'INTERNI', customModules: items });
  assert.deepEqual(remaining, [], 'deleted template is gone from the list');
  assert.equal(items[0].content, '<p>Modificato</p>');
  assert.equal(findTemplateInstance(items, 'tpl')?.id, 'i1', 'edited copy keeps its origin link');
});

test('explicit duplication is distinct from removal and keeps order through reopen', () => {
  const template = { id: 'tpl', title: 'Clausola', content: '<p>Testo</p>' };
  const custom = { id: 'c1', title: 'Libero', content: '<p>Libero</p>' };
  let items = [instantiateTemplate(template, 'i1'), custom];
  items = duplicateInstance(items, 'i1', 'i2');
  assert.deepEqual(ids(items), ['i1', 'i2', 'c1']);
  assert.equal(templateInstances(items, 'tpl').length, 2);
  assert.deepEqual(planTemplateToggle(items, 'tpl'), { kind: 'ambiguous', count: 2 });
  assert.equal(toggleTemplate(items, template, 'x'), items, 'ambiguous toggle never removes copies');
  assert.equal(duplicateInstance(items, 'missing', 'x'), items);
  assert.equal(duplicateInstance(items, 'i1', 'c1'), items, 'never reuses an existing instance ID');
  items = removeInstance(items, 'i1');
  assert.deepEqual(ids(items), ['i2', 'c1']);
  const reopened = JSON.parse(JSON.stringify({ customModules: items })).customModules;
  assert.deepEqual(reopened, items);
  assert.deepEqual(planTemplateToggle(reopened, 'tpl'), { kind: 'remove', instance: reopened[0] });
});

test('history without origin is never associated with a template, even with identical text', () => {
  const template = { id: 'tpl', title: 'Same', content: 'Text' };
  const legacy = [{ id: 'old1', title: 'Same', content: 'Text' }, { id: 'old2', title: 'Same', content: 'Text' }];
  assert.equal(isTemplateSelected(legacy, 'tpl'), false);
  assert.deepEqual(planTemplateToggle(legacy, 'tpl'), { kind: 'add' });
  assert.deepEqual(ids(toggleTemplate(legacy, template, 'n')), ['old1', 'old2', 'n']);
  assert.equal(templateInstances([{ id: 'u', content: '' }], undefined).length, 0);
});

test('confirming the same new module twice does not duplicate it', () => {
  const draft = { id: 'new', title: 'Bozza', content: '' };
  const once = confirmModule([], draft, true);
  assert.deepEqual(confirmModule(once, draft, true), once);
});

/* #100 — manual order of clauses, by instance ID, persisted in the quote */

test('moveInstance reorders three modules, two of them with the same title', () => {
  const items = [
    { id: 'i1', templateId: 'tpl-a', title: 'Garanzia', content: '<p>A</p>' },
    { id: 'i2', templateId: 'tpl-b', title: 'Garanzia', content: '<p>B</p>' },
    { id: 'i3', title: 'Note', content: '<p>C</p>' },
  ];
  assert.deepEqual(ids(moveInstance(items, 'i2', 'up')), ['i2', 'i1', 'i3']);
  assert.deepEqual(ids(moveInstance(items, 'i1', 'down')), ['i2', 'i1', 'i3']);
  assert.deepEqual(ids(moveInstance(items, 'i3', 'up')), ['i1', 'i3', 'i2']);
  // Same-title copies keep their own content and origin after the move.
  const moved = moveInstance(items, 'i2', 'up');
  assert.equal(moved[0].content, '<p>B</p>');
  assert.equal(moved[0].templateId, 'tpl-b');
  assert.equal(moved[1].templateId, 'tpl-a');
  // The input is not mutated.
  assert.deepEqual(ids(items), ['i1', 'i2', 'i3']);
});

test('moveInstance boundaries: first cannot go up, last cannot go down, unknown IDs are ignored', () => {
  const items = [{ id: 'a', title: 'X', content: '' }, { id: 'b', title: 'X', content: '' }, { id: 'c', title: 'Y', content: '' }];
  assert.equal(canMoveInstance(items, 'a', 'up'), false);
  assert.equal(canMoveInstance(items, 'c', 'down'), false);
  assert.equal(canMoveInstance(items, 'a', 'down'), true);
  assert.equal(canMoveInstance(items, 'c', 'up'), true);
  assert.equal(canMoveInstance(items, 'missing', 'up'), false);
  assert.equal(moveInstance(items, 'a', 'up'), items, 'blocked move returns the same list');
  assert.equal(moveInstance(items, 'c', 'down'), items);
  assert.equal(moveInstance(items, 'missing', 'down'), items);
  assert.deepEqual(ids(moveInstance([items[0]], 'a', 'down')), ['a']);
  assert.deepEqual(moveInstance([], 'a', 'up'), []);
});

test('moved order survives a JSON round-trip and is independent from the template library', () => {
  const template = { id: 'tpl', title: 'Clausola', content: '<p>T</p>' };
  let items = [instantiateTemplate(template, 'i1'), { id: 'c1', title: 'Libero', content: '' }, instantiateTemplate(template, 'i2')];
  items = moveInstance(items, 'i2', 'up');
  items = moveInstance(items, 'i2', 'up');
  assert.deepEqual(ids(items), ['i2', 'i1', 'c1']);
  const reopened = JSON.parse(JSON.stringify({ customModules: items })).customModules;
  assert.deepEqual(ids(reopened), ['i2', 'i1', 'c1']);
  // Template library order and content are not affected by the quote order.
  assert.deepEqual(templatesForQuote([template], { type: 'INTERNI', customModules: reopened }).map(t => t.id), ['tpl']);
  assert.equal(template.title, 'Clausola');
});
