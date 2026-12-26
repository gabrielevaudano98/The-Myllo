// The page of notes for Tiptap (ProseMirror): a flat list of lines, each with the id of its row. Flat on purpose:
// a line changes kind, moves and is saved by itself, and two people writing in different places do not collide.
import { Extension, InputRule, Mark, Node, type Editor } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import Document from '@tiptap/extension-document';
import Highlight from '@tiptap/extension-highlight';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import Strike from '@tiptap/extension-strike';
import Text from '@tiptap/extension-text';
import Underline from '@tiptap/extension-underline';
import { UndoRedo } from '@tiptap/extensions';
import { Fragment, Slice, type Node as PmNode, type Schema } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { ClientNote, ClientNoteKind, NoteMark, NoteRun } from '../../../types';
import { isNoteKind, kindAfter, NOTE_KIND_LABELS, NOTE_MARKS, NOTE_MAX, readLine, type NoteLine } from '../../domain/clientNotes';
import { noteLineView, REDRAW, type LineTools } from './noteLineView';

export interface LineAttrs { id: string | null; kind: ClientNoteKind; dueOn: string | null; dueTime: string | null; assignee: string | null; doneAt: string | null }
const BLANK: LineAttrs = { id: null, kind: 'text', dueOn: null, dueTime: null, assignee: null, doneAt: null };
/** Changes that come from outside the editor: not written back, not undone with «Annulla». */
export const OUTSIDE = 'outside';

// ---------- Lines to document and back ----------

export function lineNode(schema: Schema, line: NoteLine & { id?: string | null }): PmNode {
  const runs: NoteRun[] = line.runs ?? (line.text ? [{ text: line.text }] : []);
  return schema.nodes.line.create({
    ...BLANK, id: line.id ?? null, kind: line.kind, dueOn: line.dueOn ?? null, dueTime: line.dueTime ?? null, assignee: line.assignee ?? null, doneAt: line.doneAt ?? null,
  }, runs.map(run => schema.text(run.text, [
    ...(run.marks ?? []).map(mark => schema.marks[mark].create()),
    ...(run.link ? [schema.marks.link.create({ href: run.link })] : []),
  ])));
}

export function readPage(doc: PmNode): (NoteLine & { id: string })[] {
  const lines: (NoteLine & { id: string })[] = [];
  doc.forEach(node => {
    const { id, kind, dueOn, dueTime, assignee, doneAt } = node.attrs as LineAttrs;
    const runs: NoteRun[] = [];
    node.forEach(child => {
      const marks = NOTE_MARKS.filter(mark => child.marks.some(other => other.type.name === mark)) as NoteMark[];
      const link = child.marks.find(mark => mark.type.name === 'link')?.attrs.href as string | undefined;
      runs.push({ text: child.text ?? '', ...(marks.length ? { marks } : {}), ...(link ? { link } : {}) });
    });
    if (id) lines.push({ id, kind, text: node.textContent, runs, dueOn, dueTime, assignee, doneAt });
  });
  return lines;
}

/** Brings the document to `lines`, touching only what differs, so that the caret and the keyboard stay put. */
export function showLines(editor: Editor, lines: readonly ClientNote[]): void {
  const { state, view } = editor;
  const { doc, schema, selection } = state;
  if (!lines.length && doc.childCount === 1 && !doc.firstChild!.content.size) return;
  const next = lines.length ? lines.map(line => lineNode(schema, line)) : [lineNode(schema, { kind: 'text', text: '', id: crypto.randomUUID() })];
  let start = 0;
  let from = 0;
  while (start < doc.childCount && start < next.length && doc.child(start).eq(next[start])) from += doc.child(start++).nodeSize;
  if (start === doc.childCount && start === next.length) return;
  let tail = 0;
  let to = doc.content.size;
  while (tail < doc.childCount - start && tail < next.length - start && doc.child(doc.childCount - 1 - tail).eq(next[next.length - 1 - tail])) to -= doc.child(doc.childCount - 1 - tail++).nodeSize;
  const caret = { id: selection.$head.parent.attrs.id as string | null, offset: selection.$head.parentOffset };
  const tr = state.tr.replaceWith(from, to, next.slice(start, next.length - tail)).setMeta(OUTSIDE, true).setMeta('addToHistory', false);
  const place = findLine(tr.doc, caret.id);
  if (place && selection.empty) tr.setSelection(TextSelection.create(tr.doc, place.pos + 1 + Math.min(caret.offset, place.node.content.size)));
  else if (!place) tr.setSelection(TextSelection.create(tr.doc, 1));
  view.dispatch(tr);
}

export const drawAgain = (editor: Editor) => { for (const line of Array.from(editor.view.dom.children)) line.dispatchEvent(new Event(REDRAW)); };

export function findLine(doc: PmNode, id: string | null): { node: PmNode; pos: number; index: number } | null {
  let found: { node: PmNode; pos: number; index: number } | null = null;
  if (id) doc.forEach((node, pos, index) => { if (node.attrs.id === id) found = { node, pos, index }; });
  return found;
}

/** The line with the caret. */
export const currentLine = (state: EditorState) => {
  const { $head } = state.selection;
  const node = $head.node(1);
  return { node, attrs: node.attrs as LineAttrs, pos: $head.before(1), index: $head.index(0) };
};

// ---------- What the buttons do ----------
// Each is one step for «Annulla», however soon it follows the writing.

const setAttrs = (tr: Transaction, pos: number, attrs: Partial<LineAttrs>) => tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, ...attrs });

/** All the lines touched by the selection take that kind; the same kind twice goes back to plain text. */
export function setKind(editor: Editor, kind: ClientNoteKind, toggle = true): void {
  const { state, view } = editor;
  const places: { pos: number; kind: ClientNoteKind }[] = [];
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => { places.push({ pos, kind: node.attrs.kind }); return false; });
  const next = toggle && places.every(place => place.kind === kind) ? 'text' : kind;
  const tr = state.tr;
  for (const { pos } of places) setAttrs(tr, pos, { kind: next });
  view.dispatch(closeHistory(tr).scrollIntoView());
}

export function setLine(editor: Editor, id: string, attrs: Partial<LineAttrs>): void {
  const line = findLine(editor.state.doc, id);
  if (line) editor.view.dispatch(closeHistory(setAttrs(editor.state.tr, line.pos, attrs)));
}

/** Moves a line so that it stands before the one now at `to` (the number of lines = at the end). */
export function moveLine(editor: Editor, from: number, to: number): boolean {
  const { state, view } = editor;
  const { doc, selection } = state;
  if (to === from || to === from + 1 || to < 0 || to > doc.childCount) return false;
  const start = (index: number) => { let pos = 0; for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize; return pos; };
  const node = doc.child(from);
  const pos = start(from);
  const offset = selection.$head.index(0) === from ? selection.$head.parentOffset : 0;
  const tr = state.tr.delete(pos, pos + node.nodeSize);
  const target = tr.mapping.map(start(to));
  tr.insert(target, node).setSelection(TextSelection.create(tr.doc, target + 1 + offset));
  view.dispatch(closeHistory(tr).scrollIntoView());
  return true;
}

/** A new line under `index` (−1 = at the end of the page), with the caret in it. */
export function addLine(editor: Editor, index: number, line: NoteLine): void {
  const { state, view } = editor;
  const { doc } = state;
  const last = doc.lastChild!;
  const tr = state.tr;
  let pos = doc.content.size;
  if (index < 0 && !last.content.size) { pos -= last.nodeSize; setAttrs(tr, pos, { ...BLANK, id: last.attrs.id, kind: line.kind }); if (line.text) tr.insertText(line.text, pos + 1); }
  else {
    if (index >= 0) { pos = 0; for (let i = 0; i <= index; i++) pos += doc.child(i).nodeSize; }
    tr.insert(pos, lineNode(state.schema, line));
  }
  view.dispatch(closeHistory(tr).setSelection(TextSelection.create(tr.doc, pos + 1 + line.text.length)).scrollIntoView());
  view.focus();
}

/** Dictated words go where the caret is, or in a line of their own at the end; the page does not take the focus. */
export function insertSpoken(editor: Editor, spoken: string, atEnd: boolean): void {
  const { state, view } = editor;
  const tr = state.tr;
  if (atEnd) {
    if (state.doc.lastChild!.content.size) tr.insert(state.doc.content.size, lineNode(state.schema, { kind: 'text', text: '' }));
    tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1));
  }
  const { $to } = tr.selection;
  const before = $to.parent.textBetween(0, $to.parentOffset);
  const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size);
  const text = !before.trim() || /[.!?]\s*$/.test(before) ? spoken.charAt(0).toUpperCase() + spoken.slice(1) : spoken;
  const lead = before && !/[\s(«'’]$/.test(before) && !/^[.,;:!?)]/.test(text) ? ' ' : '';
  const tail = /^[\p{L}\p{N}]/u.test(after) ? ' ' : '';
  tr.insertText(lead + text + tail, $to.pos);
  tr.setSelection(TextSelection.create(tr.doc, $to.pos + lead.length + text.length));
  view.dispatch(closeHistory(tr).scrollIntoView());
}

export function deleteLines(editor: Editor): void {
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  const all = $from.index(0) === 0 && $to.index(0) === state.doc.childCount - 1;
  const tr = all ? state.tr.replaceWith(0, state.doc.content.size, lineNode(state.schema, { kind: 'text', text: '' })) : state.tr.delete($from.before(1), $to.after(1));
  view.dispatch(closeHistory(tr).setSelection(TextSelection.near(tr.doc.resolve(Math.min($from.before(1) + 1, tr.doc.content.size)))).scrollIntoView());
}

// ---------- The keyboard ----------

function enter(editor: Editor): boolean {
  const { state, view } = editor;
  const { $from, empty } = state.selection;
  const { node, attrs, pos } = currentLine(state);
  // Enter on an empty item ends the list.
  if (empty && !node.content.size && attrs.kind !== 'text') { view.dispatch(setAttrs(state.tr, pos, { ...BLANK, id: attrs.id })); return true; }
  const line = state.schema.nodes.line;
  // At the start of a line the new one opens above, and what is written keeps its row.
  if (empty && !$from.parentOffset && node.content.size) { view.dispatch(state.tr.insert(pos, line.create({ ...BLANK, kind: kindAfter(attrs.kind) })).scrollIntoView()); return true; }
  const tr = state.tr.deleteSelection();
  const at = tr.selection.$from;
  tr.split(at.pos, 1, [{ type: line, attrs: { ...BLANK, kind: kindAfter(at.node(1).attrs.kind) } }]);
  view.dispatch(tr.scrollIntoView());
  return true;
}

function backspace(editor: Editor): boolean {
  const { selection } = editor.state;
  const { attrs, pos } = currentLine(editor.state);
  if (!selection.empty || selection.$from.parentOffset) return false;
  if (editor.commands.undoInputRule()) return true;
  if (attrs.kind === 'text') return false;
  editor.view.dispatch(setAttrs(editor.state.tr, pos, { ...BLANK, id: attrs.id }));
  return true;
}

const step = (by: -1 | 1) => ({ editor }: { editor: Editor }) => { const { index } = currentLine(editor.state); moveLine(editor, index, by < 0 ? index - 1 : index + 2); return true; };

// ---------- Paste ----------

const textLines = (text: string, schema: Schema, inLine: boolean) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (inLine && lines.length === 1) return new Slice(Fragment.from(lines[0] ? schema.text(lines[0]) : null), 0, 0);
  const nodes = lines.map(line => { const { done, ...read } = readLine(line); return lineNode(schema, { ...read, doneAt: done ? new Date().toISOString() : null }); });
  return new Slice(Fragment.from(nodes), 1, 1);
};

/** Lists copied from other programs wrap each item in a paragraph, which here would be a line of its own. */
function flatItems(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const paragraph of Array.from(page.querySelectorAll('li > p'))) paragraph.replaceWith(...Array.from(paragraph.childNodes));
  return page.body.innerHTML;
}

const prefix: Partial<Record<ClientNoteKind, string>> = { bullet: '- ', number: '1. ', callout: '> ' };

// ---------- Extensions ----------

const TAGS: Partial<Record<ClientNoteKind, string>> = { heading: 'h3', subheading: 'h4' };
const PLACEHOLDERS: Partial<Record<ClientNoteKind, string>> = { text: 'Scrivi, oppure premi / per scegliere' };
export const placeholderOf = (kind: ClientNoteKind) => PLACEHOLDERS[kind] ?? NOTE_KIND_LABELS[kind];

const attr = { default: null, rendered: false };
const Line = (tools: LineTools) => Node.create({
  name: 'line',
  content: 'text*',
  defining: true,
  addAttributes: () => ({ id: attr, kind: { default: 'text', rendered: false }, dueOn: attr, dueTime: attr, assignee: attr, doneAt: attr }),
  parseHTML: () => [
    { tag: '[data-note-kind]', getAttrs: element => ({ kind: isNoteKind(element.dataset.noteKind) ? element.dataset.noteKind : 'text' }) },
    { tag: 'h1', attrs: { kind: 'heading' } }, { tag: 'h2', attrs: { kind: 'heading' } },
    ...['h3', 'h4', 'h5', 'h6'].map(tag => ({ tag, attrs: { kind: 'subheading' } })),
    { tag: 'li', getAttrs: element => ({ kind: element.querySelector(':scope > input[type="checkbox"], :scope > label input[type="checkbox"]') ? 'task' : element.closest('ul, ol')?.tagName === 'OL' ? 'number' : 'bullet' }) },
    { tag: 'p' },
  ],
  renderHTML: ({ node }) => [TAGS[node.attrs.kind as ClientNoteKind] ?? 'p', { 'data-note-kind': node.attrs.kind }, 0],
  addNodeView: () => noteLineView(tools),
  addInputRules() {
    return [new InputRule({
      find: /^(?:#{1,3}|[-*•]|\d{1,3}[.)]|\[[ xX]?\]|>)\s$/,
      handler: ({ state, range, match }) => {
        const { attrs, pos } = currentLine(state);
        const read = readLine(match[0]);
        // Inside a list only «[] » still means something: the item becomes a task.
        if (attrs.kind !== 'text' && !(attrs.kind === 'bullet' && read.kind === 'task')) return null;
        state.tr.delete(range.from, range.to).setNodeMarkup(pos, undefined, { ...attrs, kind: read.kind, doneAt: read.done ? new Date().toISOString() : null });
      },
    })];
  },
  addKeyboardShortcuts: () => ({
    Enter: ({ editor }) => enter(editor),
    'Shift-Enter': ({ editor }) => enter(editor),
    Backspace: ({ editor }) => backspace(editor),
    'Alt-ArrowUp': step(-1),
    'Alt-ArrowDown': step(1),
    'Mod-Enter': ({ editor }) => {
      const { attrs, pos } = currentLine(editor.state);
      if (attrs.kind !== 'task') return false;
      editor.view.dispatch(setAttrs(editor.state.tr, pos, { doneAt: attrs.doneAt ? null : new Date().toISOString() }));
      return true;
    },
  }),
  addProseMirrorPlugins() {
    return [new Plugin({
      // Every line has its own row and fits in it, whatever was split, pasted or joined.
      appendTransaction: (transactions, _before, { doc, tr }) => {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        const seen = new Set<string>();
        const cuts: number[] = [];
        doc.forEach((node, pos) => {
          const { id, kind, dueOn, assignee, doneAt } = node.attrs as LineAttrs;
          const fresh = !id || seen.has(id);
          if (fresh || (kind !== 'task' && (dueOn || assignee || doneAt))) tr.setNodeMarkup(pos, undefined, { ...(kind === 'task' ? node.attrs : { ...BLANK, id, kind }), ...(fresh ? { id: crypto.randomUUID() } : {}) });
          if (id) seen.add(id);
          for (let at = NOTE_MAX; at < node.content.size; at += NOTE_MAX) cuts.push(pos + 1 + at);
        });
        for (const cut of cuts.reverse()) tr.split(cut, 1, [{ type: doc.type.schema.nodes.line, attrs: { ...BLANK, id: crypto.randomUUID() } }]);
        return tr.docChanged ? tr : null;
      },
      props: {
        decorations: state => {
          const { pos, node } = currentLine(state);
          return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { 'data-active': 'true' })]);
        },
        transformPastedHTML: flatItems,
        clipboardTextParser: (text, $context, _plain, view) => textLines(text, view.state.schema, $context.parent.type.name === 'line'),
        clipboardTextSerializer: slice => {
          const lines: string[] = [];
          slice.content.forEach(node => lines.push(slice.content.childCount === 1 ? node.textContent
            : (node.attrs.kind === 'task' ? `[${node.attrs.doneAt ? 'x' : ' '}] ` : prefix[node.attrs.kind as ClientNoteKind] ?? '') + node.textContent));
          return lines.join('\n');
        },
      },
    })];
  },
});

/** The formatting has shortcuts but no signs: «*» and «_» stay what they are in a measure or a code. */
const plain = <T extends Mark>(mark: T) => mark.extend({ addInputRules: () => [], addPasteRules: () => [] }) as T;

export const noteExtensions = (tools: LineTools) => [
  Document.extend({ content: 'line+' }), Text, Line(tools), UndoRedo,
  plain(Bold), plain(Italic), Underline, plain(Strike), plain(Highlight),
  Link.extend({ inclusive: false }).configure({ openOnClick: true, autolink: true, linkOnPaste: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
  Extension.create({ name: 'noteEscape', addKeyboardShortcuts: () => ({ Escape: ({ editor }) => editor.commands.blur() }) }),
];
