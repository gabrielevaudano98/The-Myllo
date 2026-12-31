import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextToolbarIndex } from '../src/utils/richTextToolbar.ts';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const shell = read('src/components/RichTextEditor.tsx');
const area = read('src/components/richtext/RichTextArea.tsx');

test('arrow, Home and End keys move between toolbar buttons and wrap around', () => {
  assert.equal(nextToolbarIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextToolbarIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextToolbarIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextToolbarIndex(2, 'Home', 4), 0);
  assert.equal(nextToolbarIndex(1, 'End', 4), 3);
  assert.equal(nextToolbarIndex(1, 'Enter', 4), null);
  assert.equal(nextToolbarIndex(0, 'ArrowRight', 0), null);
});

test('the label, the hint and the engine loaded on demand', () => {
  assert.match(shell, /label = DEFAULT_LABEL/);
  assert.match(shell, /<span id=\{labelId\}>\{label\}<\/span>/);
  assert.match(shell, /<p id=\{hintId\} className="ui-field__hint">\{hint\}<\/p>/);
  assert.match(shell, /import\('\.\/richtext\/RichTextArea'\)/);
  assert.doesNotMatch(shell, /from '@tiptap/, 'the first load must not carry the editor');
  assert.match(area, /'aria-labelledby': labelId/);
  assert.match(area, /'aria-describedby': hintId/);
});

test('one labelled toolbar with roving tabindex and every tool named in words', () => {
  assert.match(area, /role="toolbar"/);
  assert.match(area, /aria-label=\{`Formattazione: \$\{label\}`\}/);
  assert.match(area, /nextToolbarIndex/);
  assert.match(area, /aria-pressed/);
  for (const name of ['Grassetto', 'Corsivo', 'Sottolineato', 'Barrato', 'Evidenziato', 'Titolo', 'Sottotitolo', 'Elenco puntato', 'Elenco numerato', 'Collegamento', 'Immagine', 'Linea di separazione', 'Annulla modifica', 'Ripeti modifica']) {
    assert.ok(area.includes(`'${name}'`) || area.includes(`"${name}"`), name);
  }
});

test('modules call sites pass an explicit label', () => {
  for (const file of ['src/components/ModulesSettingsSection.tsx']) {
    assert.match(read(file), /label="Contenuto del testo"/, file);
  }
});

test('rich text uses the shared icon primitive and semantic CSS', () => {
  assert.doesNotMatch(shell + area, /\b(?:bg-white|(?:text|bg|border)-slate-\d+|ring-brand-\d+|transition-all|prose-sm|outline-none)\b/);
  const css = read('src/styles/rich-text.css');
  assert.match(css, /font-size: var\(--text-body\)/);
  assert.match(css, /:focus-visible\s*\{\s*outline: 3px solid var\(--color-focus\)/);
  assert.match(css, /\[aria-pressed="true"\]/);
  for (const file of ['src/components/ModulesSettingsSection.tsx', 'src/components/QuoteWizardStep1.tsx', 'src/pages/ModulesSettings.tsx']) {
    assert.match(read(file), /<ConfirmationModal\b/, file);
    assert.doesNotMatch(read(file), /window\.confirm\(/, file);
  }
});
