import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, ArrowUp, CalendarClock, CalendarPlus, Heading, List, ListChecks, Trash2, Type } from 'lucide-react';
import { Button, Dialog, Menu, TextField, type MenuItem } from '../../components/ui';
import type { ClientNote, ClientNoteKind } from '../../types';
import { changeNote, dueLabel, insertLines, kindAfter, moveNote, newNote, NOTE_KIND_LABELS, NOTE_KINDS, NOTE_MAX, readLine, sortNotes } from '../domain/clientNotes';
import { followUpIn } from '../domain/followUp';
import type { ClientNotesSource } from '../hooks/useClientNotes';
import { logger } from '../services/logger';

const DAYS = [['Oggi', 0], ['Domani', 1], ['Tra 7 giorni', 7]] as const;
const ICONS: Record<ClientNoteKind, React.ReactNode> = {
  text: <Type aria-hidden="true" size={18} />, heading: <Heading aria-hidden="true" size={18} />,
  bullet: <List aria-hidden="true" size={18} />, task: <ListChecks aria-hidden="true" size={18} />,
};
/** Pause in the writing after which it is saved; leaving the page saves at once. */
const SAVE_AFTER = 1500;

/** Deadline of one task. Mounted only while open. */
const DueDialog: React.FC<{ note: ClientNote; onClose: () => void; onSave: (dueOn: string | null) => void }> = ({ note, onClose, onSave }) => {
  const [dueOn, setDueOn] = useState(note.dueOn ?? '');
  const field = useRef<HTMLInputElement>(null);
  return <Dialog open onClose={onClose} title="Scadenza" description={note.text || undefined} variant="sheet" initialFocus={field}
    footer={<>
      {note.dueOn && <Button className="note-due__remove" variant="ghost" onClick={() => onSave(null)}>Togli scadenza</Button>}
      <Button variant="outline" onClick={onClose}>Annulla</Button>
      <Button onClick={() => onSave(dueOn || null)}>Salva</Button>
    </>}>
    <div className="note-due">
      <TextField ref={field} label="Entro il" type="date" value={dueOn} onChange={event => setDueOn(event.target.value)} />
      <div role="group" aria-label="Scadenze rapide" className="filter-chips">
        {DAYS.map(([label, days]) => { const day = followUpIn(days); return <button key={days} type="button" className="filter-chip" aria-pressed={dueOn === day} onClick={() => setDueOn(dueOn === day ? '' : day)}>{label}</button>; })}
      </div>
    </div>
  </Dialog>;
};

/**
 * «Note» of the client sheet: one free page per customer, never on a quote. Text, titles, lists and tasks with a
 * deadline live together; every line is a row, so two people writing in different places do not overwrite each other.
 */
export const ClientNotes: React.FC<{ clientId: string; source: ClientNotesSource }> = ({ clientId, source }) => {
  const { notes, canWrite } = source;
  // Lines changed here and not stored yet: they win over the stored copy, also when that is refreshed.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ClientNote>>(() => new Map());
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [active, setActive] = useState<string | null>(null);
  const [dueFor, setDueFor] = useState<ClientNote | null>(null);
  const [deleted, setDeleted] = useState<ClientNote | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [first] = useState(() => newNote({ kind: 'text', text: '' }, { clientId, position: 1024 }));

  const page = useMemo(() => {
    const stored = notes.filter(note => !drafts.has(note.id));
    const lines = sortNotes([...stored, ...drafts.values()].filter(note => !gone.has(note.id)));
    return lines.length || !canWrite ? lines : [first];
  }, [notes, drafts, gone, canWrite, first]);

  const card = useRef<HTMLElement>(null);
  const fields = useRef(new Map<string, HTMLTextAreaElement>());
  const latest = useRef({ page, source, drafts });
  latest.current.page = page;
  latest.current.source = source;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());

  const putDrafts = useCallback((next: ReadonlyMap<string, ClientNote>) => { latest.current.drafts = next; setDrafts(next); }, []);
  /** Stores what changed, one line at a time. An empty line nobody wrote under is not worth a row. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      let wrote = false;
      try {
        for (const note of [...latest.current.drafts.values()]) {
          const { page, source, drafts } = latest.current;
          if (drafts.get(note.id) !== note) continue;
          const isNew = !source.notes.some(other => other.id === note.id);
          if (isNew && !note.text && !page.slice(page.findIndex(other => other.id === note.id) + 1).some(other => other.text)) continue;
          await source.save(note, isNew);
          wrote = true;
          if (latest.current.drafts.get(note.id) !== note) continue;
          const rest = new Map(latest.current.drafts);
          rest.delete(note.id);
          putDrafts(rest);
        }
        if (wrote) setSaveState('saved');
      } catch (error) {
        logger.warn('notes.save_failed', { error: (error as Error)?.name });
        setSaveState('failed');
      }
    });
    return saving.current;
  }, [putDrafts]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); void flush(); };
  }, [flush]);

  if (!source.available || (!canWrite && !notes.length)) return null;

  const change = (changed: readonly ClientNote[], soon = false) => {
    const next = new Map(latest.current.drafts);
    for (const note of changed) next.set(note.id, note);
    putDrafts(next);
    setSaveState(state => state === 'failed' ? state : 'idle');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), soon ? 0 : SAVE_AFTER);
  };
  /** Focus in the same gesture: a phone opens the keyboard only then. */
  const focusLine = (id: string, caret?: number) => {
    const field = fields.current.get(id);
    if (!field) return;
    field.focus();
    const at = caret ?? field.value.length;
    field.setSelectionRange(at, at);
  };
  const changeAndFocus = (changed: readonly ClientNote[], id: string, caret?: number) => { flushSync(() => change(changed)); focusLine(id, caret); };

  const remove = async (note: ClientNote) => {
    const next = new Map(latest.current.drafts);
    next.delete(note.id);
    putDrafts(next);
    setGone(ids => new Set(ids).add(note.id));
    // After a save already on its way, or the line would come back.
    saving.current = saving.current.then(async () => {
      if (!latest.current.source.notes.some(other => other.id === note.id)) return;
      try { await latest.current.source.remove(note); }
      catch (error) {
        logger.warn('notes.remove_failed', { error: (error as Error)?.name });
        setGone(ids => { const rest = new Set(ids); rest.delete(note.id); return rest; });
        setSaveState('failed');
      }
    });
    await saving.current;
  };
  const restore = (note: ClientNote) => {
    setDeleted(null);
    flushSync(() => { setGone(ids => { const rest = new Set(ids); rest.delete(note.id); return rest; }); change([note], true); });
    focusLine(note.id);
  };

  const append = (kind: ClientNoteKind) => {
    const last = page[page.length - 1];
    // A blank line at the end is where the new one goes.
    if (last && !last.text) return changeAndFocus([changeNote(last, { kind })], last.id);
    const { added } = insertLines(page, null, [{ kind, text: '' }], clientId);
    changeAndFocus(added, added[0].id);
  };
  const current = page.find(note => note.id === active);
  const choose = (kind: ClientNoteKind) => {
    if (!current) return append(kind);
    const caret = fields.current.get(current.id)?.selectionStart;
    changeAndFocus([changeNote(current, { kind: current.kind === kind ? 'text' : kind })], current.id, caret);
  };

  const type = (note: ClientNote, field: HTMLTextAreaElement) => {
    const { value } = field;
    if (deleted) setDeleted(null);
    if (!value.includes('\n')) {
      const line = note.kind === 'text' && field.selectionStart < value.length + 1 ? readLine(value) : null;
      if (line && line.kind !== 'text') return changeAndFocus([changeNote(note, { kind: line.kind, text: line.text, done: line.done })], note.id, Math.max(0, field.selectionStart - (value.length - line.text.length)));
      return change([changeNote(note, { text: value })]);
    }
    // Enter, or several lines pasted. Enter on an empty item ends the list.
    if (value === '\n' && note.kind !== 'text') return changeAndFocus([changeNote(note, { kind: 'text', text: '' })], note.id);
    const before = value.slice(0, field.selectionStart).split('\n');
    const [head, ...tail] = value.split('\n');
    const opening = note.kind === 'text' ? readLine(head) : { kind: note.kind, text: head };
    const lines = tail.map(text => readLine(text, kindAfter(opening.kind)));
    const { added, moved } = insertLines(page, note.id, lines, clientId);
    const place = moved.find(other => other.id === note.id)?.position;
    const target = before.length > 1 ? added[before.length - 2] : null;
    changeAndFocus([...moved, changeNote(note, { ...opening, position: place }), ...added], target?.id ?? note.id, Math.min(before[before.length - 1].length, target?.text.length ?? head.length));
  };
  const join = (upper: ClientNote, lower: ClientNote) => {
    if (upper.text.length + lower.text.length > NOTE_MAX) return;
    const caret = upper.text.length;
    void remove(lower);
    changeAndFocus([changeNote(upper, { text: upper.text + lower.text })], upper.id, caret);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>, note: ClientNote, index: number) => {
    const field = event.currentTarget;
    if (event.nativeEvent.isComposing || field.selectionStart !== field.selectionEnd || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const caret = field.selectionStart;
    const [above, below] = [page[index - 1], page[index + 1]];
    if (event.altKey) {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const moved = moveNote(page, note.id, event.key === 'ArrowUp' ? -1 : 1);
      if (moved.length) changeAndFocus(moved, note.id, caret);
      return;
    }
    if (event.key === 'Backspace' && caret === 0) {
      if (note.kind !== 'text') { event.preventDefault(); changeAndFocus([changeNote(note, { kind: 'text' })], note.id, 0); }
      else if (above) { event.preventDefault(); join(above, note); }
    } else if (event.key === 'Delete' && caret === field.value.length && below) { event.preventDefault(); join(note, below); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const other = event.key === 'ArrowUp' ? above : below;
      const oneLine = field.scrollHeight < 2 * parseFloat(getComputedStyle(field).lineHeight);
      if (!other || !(oneLine || caret === (event.key === 'ArrowUp' ? 0 : field.value.length))) return;
      event.preventDefault();
      focusLine(other.id, Math.min(caret, other.text.length));
    }
  };

  const at = current ? page.indexOf(current) : -1;
  const later = (work: () => void) => () => requestAnimationFrame(work);
  const items: MenuItem[] = current ? [
    ...(current.kind === 'task' && !current.doneAt ? [{ id: 'due', label: 'Scadenza', icon: <CalendarClock size={18} />, onSelect: () => setDueFor(current) }] : []),
    { id: 'up', label: 'Sposta su', icon: <ArrowUp size={18} />, disabled: at === 0, onSelect: later(() => changeAndFocus(moveNote(page, current.id, -1), current.id)) },
    { id: 'down', label: 'Sposta giù', icon: <ArrowDown size={18} />, disabled: at === page.length - 1, onSelect: later(() => changeAndFocus(moveNote(page, current.id, 1), current.id)) },
    { id: 'delete', label: 'Elimina riga', icon: <Trash2 size={18} />, tone: 'danger', separated: true, onSelect: later(() => {
      const near = page[at + 1] ?? page[at - 1];
      if (current.text) setDeleted(current);
      void remove(current);
      if (near) focusLine(near.id);
    }) },
  ] : [];
  const todo = page.filter(note => note.kind === 'task' && !note.doneAt && note.text).length;
  const last = page[page.length - 1];

  const line = (note: ClientNote, index: number) => {
    const due = note.dueOn && !note.doneAt ? dueLabel(note.dueOn) : null;
    const dueText = due && <><CalendarClock aria-hidden="true" size={16} />{due.text}</>;
    return <div key={note.id} className="note-line" data-kind={note.kind} data-done={note.doneAt ? true : undefined}>
      {note.kind === 'task' && <label className="note-line__check">
        <input type="checkbox" checked={!!note.doneAt} disabled={!canWrite} aria-label={`Fatta: ${note.text || 'attività senza testo'}`}
          onChange={event => change([changeNote(note, { done: event.target.checked })], true)} />
      </label>}
      {note.kind === 'bullet' && <span className="note-line__dot" aria-hidden="true">•</span>}
      <div className="note-line__body">
        {canWrite ? <div className="note-line__grow" data-value={note.text}>
          <textarea ref={node => { if (node) fields.current.set(note.id, node); else fields.current.delete(note.id); }} rows={1} value={note.text} maxLength={note.text.length >= NOTE_MAX ? NOTE_MAX : undefined}
            aria-label={NOTE_KIND_LABELS[note.kind]} enterKeyHint="enter" autoCapitalize="sentences"
            placeholder={page.length === 1 && note.kind === 'text' ? 'Scrivi qui: cosa vi siete detti, colori scelti, chiavi…' : note.id === active || note.kind !== 'text' ? NOTE_KIND_LABELS[note.kind] : undefined}
            onChange={event => type(note, event.target)} onKeyDown={event => onKeyDown(event, note, index)} onFocus={() => setActive(note.id)} />
        </div> : note.kind === 'heading' ? <h3 className="note-line__text">{note.text}</h3> : <p className="note-line__text">{note.text}</p>}
        {due && (canWrite ? <button type="button" className="note-line__due" data-tone={due.tone} onClick={() => setDueFor(note)}>{dueText}<span className="sr-only">Cambia scadenza</span></button>
          : <span className="note-line__due" data-tone={due.tone}>{dueText}</span>)}
      </div>
      {canWrite && note.kind === 'task' && !note.doneAt && !note.dueOn && <button type="button" className="note-line__add-due" title="Aggiungi scadenza"
        aria-label={`Aggiungi scadenza: ${note.text || 'attività senza testo'}`} onClick={() => setDueFor(note)}><CalendarPlus aria-hidden="true" size={20} /></button>}
    </div>;
  };

  return <section ref={card} className="client-card client-notes" aria-labelledby="client-notes-title"
    onBlur={event => {
      // The toolbar and its menu work on the line just left; anywhere else, on none.
      if (event.relatedTarget instanceof Node && card.current?.contains(event.relatedTarget)) return;
      setActive(null);
      void flush();
    }}>
    <div className="client-notes__head">
      <h2 id="client-notes-title" className="client-sheet__h2">Note</h2>
      {todo > 0 && <span className="client-notes__todo">{todo === 1 ? '1 attività da fare' : `${todo} attività da fare`}</span>}
      <span role="status" className="client-notes__saved">{saveState === 'saved' && !drafts.size ? 'Salvato' : ''}</span>
    </div>
    {canWrite && <div className="note-tools" role="group" aria-label="Aggiungi o cambia riga" onMouseDown={event => { if (active) event.preventDefault(); }}>
      {NOTE_KINDS.map(kind => <button key={kind} type="button" className="note-tools__kind" aria-pressed={current?.kind === kind} onClick={() => choose(kind)}>{ICONS[kind]}<span>{NOTE_KIND_LABELS[kind]}</span></button>)}
      {current && <Menu className="note-tools__menu" label="Altre azioni sulla riga" items={items} />}
    </div>}
    <div className="note-page">
      {page.map(line)}
      {canWrite && last?.text && <button type="button" className="note-page__more" onClick={() => append('text')}>Continua a scrivere…</button>}
    </div>
    <div role="status" className="client-notes__status">
      {saveState === 'failed' ? <><span>Note non salvate.</span><Button variant="ghost" onClick={() => { setSaveState('idle'); void flush(); }}>Riprova</Button></>
        : deleted && <><span>Riga eliminata.</span><Button variant="ghost" onClick={() => restore(deleted)}>Annulla</Button></>}
    </div>
    {dueFor && <DueDialog note={dueFor} onClose={() => setDueFor(null)} onSave={dueOn => {
      const note = latest.current.page.find(other => other.id === dueFor.id);
      if (note) change([changeNote(note, { dueOn })], true);
      setDueFor(null);
    }} />}
  </section>;
};
