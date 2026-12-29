import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { UserRound } from 'lucide-react';
import { Button, Dialog, TextField } from '../../../components/ui';
import type { ClientNote, ClientNoteKind } from '../../../types';
import { NOTE_KIND_LABELS, NOTE_KINDS, toLink } from '../../domain/clientNotes';
import type { NotesPage } from '../../domain/notesPage';
import type { TeamMember } from '../../hooks/useTeam';
import type { LineTools } from './noteLineView';
import { addLine, currentLine, findLine, insertSpoken, moveLine, noteExtensions, OUTSIDE, readPage, setKind, setLine, showLines, drawAgain } from './noteSchema';
import type { NoteVoice } from './NoteDictation';
import { KIND_ICONS, NoteToolbar } from './NoteToolbar';
import { TaskDialog } from './TaskDialog';

export interface NoteEditorProps { page: NotesPage; team: readonly TeamMember[]; nameOf: (userId: string) => string; /** Filled by the editor, used by «Detta» beside the title. */ voice: React.MutableRefObject<NoteVoice | null> }

interface Choice { id: string; label: string; icon: React.ReactNode; pick: () => void }
/** «/» or «@» and what follows it, up to the caret. */
interface Typed { sign: '/' | '@'; query: string; from: number; to: number }

const WORDS: Partial<Record<ClientNoteKind, string>> = { text: 'paragrafo', bullet: 'punti lista', number: 'lista numeri', task: 'da fare checklist todo compito', callout: 'importante nota riquadro' };
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function typedAt(editor: Editor): Typed | null {
  const { selection } = editor.state;
  if (!selection.empty || !editor.isFocused) return null;
  const { $from } = selection;
  const match = /(?:^|\s)([/@])([\p{L}]{0,20})$/u.exec($from.parent.textBetween(0, $from.parentOffset));
  return match ? { sign: match[1] as '/' | '@', query: match[2], from: $from.pos - match[2].length - 1, to: $from.pos } : null;
}

const LinkDialog: React.FC<{ first: string; onClose: () => void; onSave: (href: string | null) => void }> = ({ first, onClose, onSave }) => {
  const [value, setValue] = useState(first.replace(/^(?:mailto|tel):/, ''));
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const save = () => { const href = toLink(value); if (href) onSave(href); else setError('Scrivi un sito, un’email o un numero di telefono.'); };
  return <Dialog open onClose={onClose} title="Collegamento" variant="sheet" initialFocus={field} footer={<>
    {first && <Button className="note-due__remove" variant="ghost" onClick={() => onSave(null)}>Togli collegamento</Button>}
    <Button variant="outline" onClick={onClose}>Annulla</Button><Button onClick={save}>Salva</Button>
  </>}>
    <form onSubmit={event => { event.preventDefault(); save(); }}>
      <TextField ref={field} label="Sito, email o telefono" value={value} error={error || undefined} inputMode="url" autoCapitalize="none" onChange={event => { setValue(event.target.value); setError(''); }} />
    </form>
  </Dialog>;
};

/** The editor of the page: Tiptap, a bar of tools, «/» for the kinds of line and «@» for the people. */
export const NoteEditor: React.FC<NoteEditorProps> = ({ page, team, nameOf, voice }) => {
  const root = useRef<HTMLDivElement>(null);
  const engaged = useRef(false);
  const spokenAtEnd = useRef(false);
  const [details, setDetails] = useState<ClientNote | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [closed, setClosed] = useState<number | null>(null);
  const [chosen, setChosen] = useState(0);
  const [drop, setDrop] = useState<number | null>(null);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const listId = useId();
  const names = useRef(nameOf);
  names.current = nameOf;
  const onKey = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const held = useRef<Editor | null>(null);

  /** The grip of a line: the others stay still and a mark shows where it will land. */
  const drag = (event: PointerEvent, id: string) => {
    const editor = held.current;
    if (!editor || event.button) return;
    event.preventDefault();
    const grip = event.currentTarget as HTMLElement;
    grip.setPointerCapture(event.pointerId);
    let target: number | null = null;
    const nodes = () => Array.from(editor.view.dom.children).filter((node): node is HTMLElement => node.classList.contains('note-line'));
    const onMove = (move: PointerEvent) => {
      if (target === null && Math.abs(move.clientY - event.clientY) < 5) return;
      if (move.clientY < 60) window.scrollBy(0, -12); else if (move.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
      const lines = nodes();
      const boxes = lines.map(node => node.getBoundingClientRect());
      const under = boxes.findIndex(box => move.clientY < box.top + box.height / 2);
      target = under < 0 ? lines.length : under;
      const top = root.current!.getBoundingClientRect().top;
      setDrop((target < lines.length ? boxes[target].top : boxes[lines.length - 1].bottom) - top);
    };
    const finish = (commit: boolean) => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onUp);
      grip.removeEventListener('pointercancel', onCancel);
      setDrop(null);
      const line = findLine(editor.state.doc, id);
      if (commit && target !== null && line) moveLine(editor, line.index, target);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onUp);
    grip.addEventListener('pointercancel', onCancel);
  };

  const [tools] = useState<LineTools>(() => ({
    nameOf: id => names.current(id),
    onDetails: id => setDetails(page.view.lines.find(line => line.id === id) ?? null),
    onTick: (id, done) => { if (held.current) setLine(held.current, id, { doneAt: done ? new Date().toISOString() : null }); },
    onGrip: (event, id) => drag(event, id),
  }));
  const extensions = useMemo(() => noteExtensions(tools), [tools]);

  const editor = useEditor({
    extensions,
    content: { type: 'doc', content: [{ type: 'line' }] },
    editorProps: {
      attributes: { class: 'note-page', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note interne', autocapitalize: 'sentences' },
      handleKeyDown: (_view, event) => onKey.current(event),
    },
    onUpdate: ({ editor, transaction }) => { if (!transaction.getMeta(OUTSIDE)) page.write(readPage(editor.state.doc)); },
  }, [extensions]);
  held.current = editor;

  // What changes elsewhere, in the list of tasks or on another device, comes into the page.
  const { lines } = useSyncExternalStore(page.subscribe, page.snapshot);
  useLayoutEffect(() => { showLines(editor, lines); }, [editor, lines]);
  // Names arrive after the page: the lines that show one are drawn again.
  useEffect(() => { drawAgain(editor); }, [editor, nameOf]);

  useEffect(() => {
    page.focusLine = id => {
      const line = findLine(editor.state.doc, id);
      if (!line) return;
      editor.commands.focus(line.pos + 1 + line.node.content.size, { scrollIntoView: false });
      const node = editor.view.nodeDOM(line.pos);
      if (node instanceof HTMLElement) node.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    return () => { page.focusLine = null; };
  }, [editor, page]);

  useEffect(() => {
    voice.current = {
      start: () => { spokenAtEnd.current = !engaged.current; },
      write: text => { insertSpoken(editor, text, spokenAtEnd.current); spokenAtEnd.current = false; },
      type: () => { if (!engaged.current) editor.commands.focus('end'); },
    };
    return () => { voice.current = null; };
  }, [editor, voice]);

  const typed = useEditorState({ editor, selector: ({ editor }) => typedAt(editor) });
  const wipe = () => { if (typed) editor.view.dispatch(editor.state.tr.delete(typed.from, typed.to)); };
  const choices: Choice[] = !typed || closed === typed.from ? []
    : typed.sign === '/' ? NOTE_KINDS.filter(kind => fold(`${NOTE_KIND_LABELS[kind]} ${WORDS[kind] ?? ''}`).split(' ').some(word => word.startsWith(fold(typed.query))))
      .map(kind => ({ id: kind, label: NOTE_KIND_LABELS[kind], icon: KIND_ICONS[kind], pick: () => { wipe(); setKind(editor, kind, false); } }))
      : team.filter(member => fold(`${member.name} ${member.isMe ? 'io' : ''}`).split(' ').some(word => word.startsWith(fold(typed.query))))
        .map(member => ({ id: member.userId, label: member.isMe ? `${member.name} (tu)` : member.name, icon: <UserRound aria-hidden="true" size={18} />, pick: () => {
          wipe();
          const { attrs } = currentLine(editor.state);
          if (attrs.id) setLine(editor, attrs.id, { kind: 'task', assignee: member.userId });
        } }));
  const open = choices.length > 0;
  const at = Math.min(chosen, choices.length - 1);
  const from = typed?.from;
  useEffect(() => { setChosen(0); }, [from, typed?.query]);
  useEffect(() => { if (from === undefined) setClosed(null); }, [from]);
  useLayoutEffect(() => {
    if (!open || from === undefined || !root.current) { setPlace(null); return; }
    const caret = editor.view.coordsAtPos(from);
    const box = root.current.getBoundingClientRect();
    const left = Math.max(0, Math.min(caret.left - box.left, box.width - 256));
    // Above the line when there is no room below (on a phone the keyboard takes it).
    const room = (window.visualViewport?.height ?? window.innerHeight) - caret.bottom;
    setPlace(room < 260 && caret.top > room ? { left, bottom: box.bottom - caret.top + 6 } : { left, top: caret.bottom - box.top + 6 });
  }, [editor, open, from]);
  useEffect(() => {
    const { dom } = editor.view;
    if (open) { dom.setAttribute('aria-controls', listId); dom.setAttribute('aria-activedescendant', `${listId}-${at}`); }
    else { dom.removeAttribute('aria-controls'); dom.removeAttribute('aria-activedescendant'); }
  }, [editor, open, at, listId]);

  const pick = (choice: Choice) => { choice.pick(); editor.view.focus(); };
  onKey.current = event => {
    if (!open || event.isComposing) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setChosen((at + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length);
    else if (event.key === 'Enter' || event.key === 'Tab') pick(choices[at]);
    else if (event.key === 'Escape') setClosed(from ?? null);
    else return false;
    event.preventDefault();
    return true;
  };

  const kind = (next: ClientNoteKind) => {
    if (!engaged.current) return addLine(editor, -1, { kind: next, text: '' });
    setKind(editor, next);
    editor.view.focus();
  };
  const saveLink = (href: string | null) => {
    setLink(null);
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!href) chain.unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent([{ type: 'text', text: href.replace(/^(?:https?:\/\/|mailto:|tel:)/, ''), marks: [{ type: 'link', attrs: { href } }] }]).run();
    else chain.setLink({ href }).run();
  };

  return <div ref={root} className="note-editor"
    onFocus={() => { engaged.current = true; }}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && root.current?.contains(event.relatedTarget)) return;
      // A dialog of a line gives the caret back; anywhere else the page is done.
      if (!details && link === null) engaged.current = false;
      void page.flush();
    }}>
    <NoteToolbar editor={editor} engaged={() => engaged.current} onKind={kind} onLink={() => setLink((editor.getAttributes('link').href as string | undefined) ?? '')}
      onDetails={() => { const { id } = currentLine(editor.state).attrs; if (id) tools.onDetails(id); }} />
    <EditorContent editor={editor} />
    {drop !== null && <div className="note-editor__drop" style={{ insetBlockStart: drop }} />}
    {open && place && <div className="note-suggest" style={{ insetInlineStart: place.left, insetBlockStart: place.top, insetBlockEnd: place.bottom }}>
      <p className="note-suggest__title" id={`${listId}-title`}>{typed?.sign === '@' ? 'Assegna l’attività a' : 'Tipo di riga'}</p>
      <div role="listbox" id={listId} aria-labelledby={`${listId}-title`}>
        {choices.map((choice, index) => <div key={choice.id} id={`${listId}-${index}`} role="option" aria-selected={index === at} className="note-suggest__item"
          ref={node => { if (node && index === at) node.scrollIntoView({ block: 'nearest' }); }}
          onMouseDown={event => event.preventDefault()} onMouseEnter={() => setChosen(index)} onClick={() => pick(choice)}>{choice.icon}{choice.label}</div>)}
      </div>
    </div>}
    {details && <TaskDialog note={details} team={team} onClose={() => setDetails(null)} onSave={change => { page.change(details.id, change); setDetails(null); }} />}
    {link !== null && <LinkDialog first={link} onClose={() => setLink(null)} onSave={saveLink} />}
  </div>;
};
