import React, { useRef, useState } from 'react';
import { CalendarClock, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Button, Dialog, TextAreaField, TextField } from '../../components/ui';
import type { ClientNote } from '../../types';
import { buildNote, dueLabel, markNote, noteError, splitNotes } from '../domain/clientNotes';
import { followUpIn } from '../domain/followUp';
import type { ClientNotesSource } from '../hooks/useClientNotes';
import { logger } from '../services/logger';

const DAYS = [['Oggi', 0], ['Domani', 1], ['Tra 7 giorni', 7]] as const;

/** Write or change one note, with an optional deadline. Mounted only while open: it always starts from the note. */
const NoteDialog: React.FC<{ note?: ClientNote; onClose: () => void; onSave: (draft: { text: string; dueOn: string }) => void; onDelete?: () => void }> = ({ note, onClose, onSave, onDelete }) => {
  const [text, setText] = useState(note?.text ?? '');
  const [dueOn, setDueOn] = useState(note?.dueOn ?? '');
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const save = () => {
    const problem = noteError({ text });
    setError(problem);
    if (problem) field.current?.focus(); else onSave({ text, dueOn });
  };
  return <Dialog open onClose={onClose} title={note ? 'Modifica nota' : 'Nuova nota'} variant="sheet" initialFocus={field}
    footer={<>
      {onDelete && <Button className="note-dialog__delete" variant="ghost" iconStart={<Trash2 aria-hidden="true" size={18} />} onClick={onDelete}>Elimina</Button>}
      <Button variant="outline" onClick={onClose}>Annulla</Button>
      <Button onClick={save}>Salva nota</Button>
    </>}>
    <div className="note-dialog">
      <TextAreaField ref={field} label="Nota" rows={4} value={text} error={error} placeholder="Es. chiavi dal portiere, portare i campioni"
        onChange={event => { setText(event.target.value); setError(null); }} />
      <div className="note-dialog__due">
        <TextField label="Scadenza" optional type="date" value={dueOn} onChange={event => setDueOn(event.target.value)} />
        <div role="group" aria-label="Scadenze rapide" className="filter-chips">
          {DAYS.map(([label, days]) => { const day = followUpIn(days); return <button key={days} type="button" className="filter-chip" aria-pressed={dueOn === day} onClick={() => setDueOn(dueOn === day ? '' : day)}>{label}</button>; })}
        </div>
      </div>
    </div>
  </Dialog>;
};

/** «Note» of the client sheet: a small to-do list for the painter, never on a quote. */
export const ClientNotes: React.FC<{ clientId: string; source: ClientNotesSource }> = ({ clientId, source }) => {
  const { notes, canWrite } = source;
  const [editing, setEditing] = useState<ClientNote | 'new' | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [deleted, setDeleted] = useState<ClientNote | null>(null);
  const [failed, setFailed] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  if (!source.available || (!canWrite && !notes.length)) return null;

  const { open, done } = splitNotes(notes);
  const attempt = async (work: () => Promise<void> | void) => {
    setFailed(false);
    try { await work(); return true; }
    catch (error) { logger.warn('notes.save_failed', { error: (error as Error)?.name }); setFailed(true); return false; }
  };
  const save = (note: ClientNote, isNew = false) => attempt(() => source.save(note, isNew));
  const submit = async (draft: { text: string; dueOn: string }) => {
    const previous = editing && editing !== 'new' ? editing : undefined;
    if (await save(buildNote(draft, { clientId, previous }), !previous)) { setEditing(null); setDeleted(null); }
  };
  const remove = async (note: ClientNote) => {
    if (!await attempt(() => source.remove(note))) return;
    setEditing(null);
    setDeleted(note);
    // The row that opened the dialog is gone: focus goes to the button that is always there.
    requestAnimationFrame(() => addRef.current?.focus());
  };

  const row = (note: ClientNote) => {
    const due = note.dueOn && !note.doneAt ? dueLabel(note.dueOn) : null;
    const content = <>
      <span className="client-note__text">{note.text}</span>
      {due && <span className="client-note__due" data-tone={due.tone}><CalendarClock aria-hidden="true" size={16} />{due.text}</span>}
    </>;
    return <li key={note.id} className="client-note" data-done={note.doneAt ? true : undefined}>
      <label className="client-note__check">
        <input type="checkbox" checked={!!note.doneAt} disabled={!canWrite} aria-label={`Fatta: ${note.text}`}
          onChange={event => { setDeleted(null); void save(markNote(note, event.target.checked)); }} />
      </label>
      {canWrite ? <button type="button" className="client-note__body" onClick={() => setEditing(note)}>{content}<span className="sr-only">Modifica</span></button>
        : <div className="client-note__body">{content}</div>}
    </li>;
  };

  return <section className="client-card client-notes" aria-labelledby="client-notes-title">
    <div className="client-sheet__info-head">
      <h2 id="client-notes-title" className="client-sheet__info-title">Note</h2>
      {canWrite && <Button ref={addRef} className="client-sheet__edit" variant="ghost" iconStart={<Plus aria-hidden="true" size={18} />} onClick={() => setEditing('new')}>Aggiungi nota</Button>}
    </div>
    {open.length > 0 ? <ul className="client-notes__list" aria-label="Note da fare">{open.map(row)}</ul>
      : <p className="client-sheet__none">{done.length ? 'Nessuna nota da fare.' : 'Colori scelti, chiavi, cose da portare. Il cliente non le vede.'}</p>}
    {done.length > 0 && <>
      <button type="button" className="client-notes__toggle" aria-expanded={showDone} onClick={() => setShowDone(shown => !shown)}><ChevronRight aria-hidden="true" size={18} />Fatte ({done.length})</button>
      {showDone && <ul className="client-notes__list" aria-label="Note fatte">{done.map(row)}</ul>}
    </>}
    <div role="status" className="client-notes__status">
      {failed ? <span>Nota non salvata. Riprova.</span> : deleted && <><span>Nota eliminata.</span><Button variant="ghost" onClick={() => { const note = deleted; setDeleted(null); void save(note, true); }}>Annulla</Button></>}
    </div>
    {editing && <NoteDialog note={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSave={draft => void submit(draft)}
      onDelete={editing === 'new' ? undefined : () => void remove(editing)} />}
  </section>;
};
