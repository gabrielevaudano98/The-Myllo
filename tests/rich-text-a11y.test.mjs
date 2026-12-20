import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextToolbarIndex } from '../src/utils/richTextToolbar.ts';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const editor = read('src/components/RichTextEditor.tsx');

test('arrow, Home and End keys move between toolbar buttons and wrap around', () => {
  assert.equal(nextToolbarIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextToolbarIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextToolbarIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextToolbarIndex(2, 'Home', 4), 0);
  assert.equal(nextToolbarIndex(1, 'End', 4), 3);
  assert.equal(nextToolbarIndex(1, 'Enter', 4), null);
  assert.equal(nextToolbarIndex(0, 'ArrowRight', 0), null);
});

test('editor exposes accessible name and hint from props with a default label', () => {
  assert.match(editor, /label\?: string/);
  assert.match(editor, /hint\?: string/);
  assert.match(editor, /label = DEFAULT_LABEL/);
  assert.match(editor, /aria-labelledby=\{labelId\}/);
  assert.match(editor, /<p className="ui-field__label" id=\{labelId\}>\{label\}<\/p>/);
  assert.match(editor, /aria-describedby=\{hint \? hintId : undefined\}/);
  assert.match(editor, /<p id=\{hintId\} className="ui-field__hint">\{hint\}<\/p>/);
  assert.doesNotMatch(editor, /aria-label="Descrizione del lavoro"/);
});

test('toolbar is a labelled role="toolbar" with roving tabindex', () => {
  assert.match(editor, /role="toolbar"/);
  assert.match(editor, /aria-label=\{`Formattazione: \$\{label\}`\}/);
  assert.match(editor, /tabIndex: focusIndex === index \? 0 : -1/);
  assert.match(editor, /onKeyDown=\{onToolbarKeyDown\}/);
});

test('bold and italic buttons expose pressed state from queryCommandState', () => {
  assert.match(editor, /aria-pressed=\{pressed\.bold\}/);
  assert.match(editor, /aria-pressed=\{pressed\.italic\}/);
  assert.match(editor, /document\.queryCommandState\('bold'\)/);
  assert.match(editor, /document\.queryCommandState\('italic'\)/);
  assert.match(editor, /document\.addEventListener\('selectionchange', updateFormatState\)/);
  assert.match(editor, /onKeyUp=\{updateFormatState\}/);
  assert.match(editor, /onMouseUp=\{updateFormatState\}/);
});

test('selection is saved on blur/mousedown and restored before toolbar commands', () => {
  assert.match(editor, /onBlur=\{saveSelection\}/);
  assert.match(editor, /onMouseDown: saveSelection/);
  assert.match(editor, /selection\.addRange\(saved\)/);
  assert.match(editor, /const execCommand = [\s\S]*?focusEditorAtSavedSelection\(\);\s*document\.execCommand/);
  assert.match(editor, /const handleList = \(\) => \{\s*focusEditorAtSavedSelection\(\);/);
});

test('toolbar buttons keep their icons-only names', () => {
  for (const name of ['Grassetto', 'Corsivo', 'Titolo', 'Elenco puntato']) {
    assert.match(editor, new RegExp(`label="${name}"`));
  }
});

test('modules call sites pass an explicit label', () => {
  for (const file of ['src/components/ModulesSettingsSection.tsx']) {
    assert.match(read(file), /label="Contenuto del modulo"/, file);
  }
});

test('rich text uses the shared icon primitive and semantic CSS', () => {
  assert.match(editor, /import \{ IconButton \} from '\.\.\/\.\.\/components\/ui'/);
  assert.equal((editor.match(/<IconButton\b/g) || []).length, 4);
  assert.doesNotMatch(editor, /\b(?:bg-white|(?:text|bg|border)-slate-\d+|ring-brand-\d+|transition-all|prose-sm|outline-none)\b/);
  const css = read('src/styles/rich-text.css');
  assert.match(css, /font-size: var\(--text-body\)/);
  assert.match(css, /:focus-visible\s*\{\s*outline: 3px solid var\(--color-focus\)/);
  assert.match(css, /\[aria-pressed="true"\]/);
  for (const file of ['src/components/ModulesSettingsSection.tsx', 'src/components/QuoteWizardStep1.tsx', 'src/pages/ModulesSettings.tsx']) {
    assert.match(read(file), /<ConfirmationModal\b/, file);
    assert.doesNotMatch(read(file), /window\.confirm\(/, file);
  }
});
