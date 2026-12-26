import React, { useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { ArrowDown, ArrowUp, Bold, CalendarClock, ChevronDown, Heading1, Heading2, Highlighter, Italic, Lightbulb, Link2, List, ListChecks, ListOrdered, Redo2, Strikethrough, Trash2, Type, Underline, Undo2 } from 'lucide-react';
import { Menu, type MenuItem } from '../../../components/ui';
import type { ClientNoteKind, NoteMark } from '../../../types';
import { NOTE_KIND_LABELS } from '../../domain/clientNotes';
import { nextToolbarIndex } from '../../utils/richTextToolbar';
import { currentLine, deleteLines, moveLine } from './noteSchema';

export const KIND_ICONS: Record<ClientNoteKind, React.ReactNode> = {
  text: <Type aria-hidden="true" size={18} />, heading: <Heading1 aria-hidden="true" size={18} />, subheading: <Heading2 aria-hidden="true" size={18} />,
  bullet: <List aria-hidden="true" size={18} />, number: <ListOrdered aria-hidden="true" size={18} />, task: <ListChecks aria-hidden="true" size={18} />, callout: <Lightbulb aria-hidden="true" size={18} />,
};
const STYLES: ClientNoteKind[] = ['text', 'heading', 'subheading', 'callout'];
const LISTS: ClientNoteKind[] = ['task', 'bullet', 'number'];
const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const keys = (letter: string) => apple ? `⌘${letter}` : `Ctrl+${letter}`;
const MARKS: { mark: NoteMark; label: string; hint: string; icon: React.ReactNode }[] = [
  { mark: 'bold', label: 'Grassetto', hint: keys('B'), icon: <Bold aria-hidden="true" size={18} /> },
  { mark: 'italic', label: 'Corsivo', hint: keys('I'), icon: <Italic aria-hidden="true" size={18} /> },
  { mark: 'underline', label: 'Sottolineato', hint: keys('U'), icon: <Underline aria-hidden="true" size={18} /> },
  { mark: 'strike', label: 'Barrato', hint: '', icon: <Strikethrough aria-hidden="true" size={18} /> },
  { mark: 'highlight', label: 'Evidenziato', hint: '', icon: <Highlighter aria-hidden="true" size={18} /> },
];

const Tool = ({ label, hint, pressed, disabled, onClick, children }: { label: string; hint?: string; pressed?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) =>
  <button type="button" className="note-tool" aria-label={label} title={hint ? `${label} (${hint})` : label} aria-pressed={pressed} aria-disabled={disabled || undefined} onClick={() => { if (!disabled) onClick(); }}>{children}</button>;

interface NoteToolbarProps {
  editor: Editor;
  /** False until something in the page is chosen: then a button adds a line at the end instead of changing one. */
  engaged: () => boolean;
  onKind: (kind: ClientNoteKind) => void;
  onLink: () => void;
  onDetails: () => void;
}

/** The bar above the page. One stop for the Tab key, then the arrows. */
export const NoteToolbar: React.FC<NoteToolbarProps> = ({ editor, engaged, onKind, onLink, onDetails }) => {
  const bar = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState(0);
  const state = useEditorState({ editor, selector: ({ editor }) => {
    const { attrs, index } = currentLine(editor.state);
    return {
      kind: attrs.kind, index, last: editor.state.doc.childCount - 1, done: !!attrs.doneAt, link: editor.isActive('link'),
      marks: MARKS.filter(({ mark }) => editor.isActive(mark)).map(({ mark }) => mark), undo: editor.can().undo(), redo: editor.can().redo(),
    };
  } });

  const buttons = () => Array.from(bar.current?.querySelectorAll<HTMLButtonElement>('button:not([role="menuitem"])') ?? []);
  useLayoutEffect(() => { buttons().forEach((button, index) => { button.tabIndex = index === stop ? 0 : -1; }); });

  const mark = (name: NoteMark) => {
    const chain = engaged() ? editor.chain().focus() : editor.chain().focus('end');
    chain.toggleMark(name).run();
  };
  const at = state.index;
  const items: MenuItem[] = [
    ...(state.kind === 'task' && !state.done ? [{ id: 'due', label: 'Scadenza', icon: <CalendarClock size={18} />, onSelect: onDetails }] : []),
    { id: 'up', label: 'Sposta su', icon: <ArrowUp size={18} />, disabled: at === 0, onSelect: () => { moveLine(editor, at, at - 1); editor.view.focus(); } },
    { id: 'down', label: 'Sposta giù', icon: <ArrowDown size={18} />, disabled: at === state.last, onSelect: () => { moveLine(editor, at, at + 2); editor.view.focus(); } },
    { id: 'delete', label: 'Elimina riga', icon: <Trash2 size={18} />, tone: 'danger', separated: true, onSelect: () => { deleteLines(editor); editor.view.focus(); } },
  ];

  return <div ref={bar} className="note-tools" role="toolbar" aria-label="Strumenti delle note"
    // The caret and the keyboard of the phone stay where they are.
    onMouseDown={event => event.preventDefault()}
    onFocus={event => { const index = buttons().indexOf(event.target as unknown as HTMLButtonElement); if (index >= 0) setStop(index); }}
    onKeyDown={event => {
      if ((event.target as Element).closest('[role="menu"]')) return;
      const list = buttons();
      const next = nextToolbarIndex(list.indexOf(event.target as HTMLButtonElement), event.key, list.length);
      if (next === null) return;
      event.preventDefault();
      list[next].focus();
    }}>
    <Menu className="note-tools__style" align="start" label="Stile della riga"
      trigger={<><span className="sr-only">Stile: </span><span className="note-tools__style-name">{NOTE_KIND_LABELS[state.kind]}</span><ChevronDown aria-hidden="true" size={16} /></>}
      items={STYLES.map(kind => ({ id: kind, label: NOTE_KIND_LABELS[kind], icon: KIND_ICONS[kind], onSelect: () => onKind(kind) }))} />
    <div className="note-tools__strip">
      <div className="note-tools__group">
        {LISTS.map(kind => <Tool key={kind} label={NOTE_KIND_LABELS[kind]} pressed={state.kind === kind} onClick={() => onKind(kind)}>{KIND_ICONS[kind]}</Tool>)}
      </div>
      <div className="note-tools__group">
        {MARKS.map(({ mark: name, label, hint, icon }) => <Tool key={name} label={label} hint={hint} pressed={state.marks.includes(name)} onClick={() => mark(name)}>{icon}</Tool>)}
        <Tool label="Collegamento" pressed={state.link} onClick={onLink}><Link2 aria-hidden="true" size={18} /></Tool>
      </div>
      <div className="note-tools__group">
        <Tool label="Annulla" hint={keys('Z')} disabled={!state.undo} onClick={() => editor.chain().focus().undo().run()}><Undo2 aria-hidden="true" size={18} /></Tool>
        <Tool label="Ripeti" disabled={!state.redo} onClick={() => editor.chain().focus().redo().run()}><Redo2 aria-hidden="true" size={18} /></Tool>
      </div>
    </div>
    <Menu className="note-tools__menu" label="Altre azioni sulla riga" items={items} />
  </div>;
};
