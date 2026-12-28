import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { ClientNote } from '../../../types';
import { changeNote, noteTasks, type NoteChange } from '../../domain/clientNotes';
import type { NotesPage } from '../../domain/notesPage';
import type { ClientNotesSource } from '../../hooks/useClientNotes';
import { useNotesView } from '../../hooks/useNotesPage';
import type { TeamMember } from '../../hooks/useTeam';
import { TaskDialog } from './TaskDialog';
import { TaskRow } from './TaskRow';

export interface Elsewhere {
  tasks: readonly ClientNote[];
  placeOf: (task: ClientNote) => string;
  onOpen: (task: ClientNote) => void;
}

/** All the tasks written in the notes of a customer, in one place. The same rows: a tick here is a tick there. */
export const NoteTasks: React.FC<{ page: NotesPage; source: ClientNotesSource; team: readonly TeamMember[]; nameOf: (userId: string) => string; /** Tasks of the same customer written elsewhere. */ elsewhere?: Elsewhere }> = ({ page, source, team, nameOf, elsewhere }) => {
  const { lines } = useNotesView(page);
  const { canWrite } = source;
  const [text, setText] = useState('');
  const [open, setOpen] = useState<ClientNote | null>(null);
  const { todo, done } = noteTasks([...lines, ...(elsewhere?.tasks ?? [])]);
  const far = new Set(elsewhere?.tasks.map(task => task.id));
  const change = (task: ClientNote, next: NoteChange) => { if (far.has(task.id)) void source.save(changeNote(task, next), false); else page.change(task.id, next); };
  if (!source.available || (!canWrite && !todo.length && !done.length)) return null;

  const row = (task: ClientNote) => <TaskRow key={task.id} task={task} place={far.has(task.id) ? elsewhere!.placeOf(task) : undefined} canWrite={canWrite} shared={team.length > 0} who={task.assignee ? nameOf(task.assignee) : undefined}
    onDone={value => change(task, { done: value })} onOpen={() => { if (far.has(task.id)) elsewhere!.onOpen(task); else page.focusLine?.(task.id); }} onDue={() => setOpen(task)} />;

  return <section className="client-card note-tasks" aria-labelledby="note-tasks-title">
    <div className="note-tasks__head">
      <h2 id="note-tasks-title" className="client-sheet__info-title">Attività</h2>
      {todo.length > 0 && <span className="note-tasks__count">{todo.length === 1 ? '1 da fare' : `${todo.length} da fare`}</span>}
    </div>
    {todo.length > 0 ? <ul className="note-tasks__list">{todo.map(row)}</ul>
      : <p className="client-sheet__none">{done.length ? 'Tutto fatto.' : 'Qui trovi le cose da fare per questo cliente, anche quelle scritte nelle note interne.'}</p>}
    {canWrite && <form className="note-tasks__add" onSubmit={event => {
      event.preventDefault();
      if (!text.trim()) return;
      page.append({ kind: 'task', text: text.trim() });
      setText('');
    }}>
      <Plus aria-hidden="true" size={20} />
      <input type="text" value={text} maxLength={500} aria-label="Nuova attività" placeholder="Aggiungi attività" enterKeyHint="done" onChange={event => setText(event.target.value)} />
      {text.trim() && <button type="submit" className="note-tasks__save">Aggiungi</button>}
    </form>}
    {done.length > 0 && <details className="note-tasks__done"><summary>{done.length === 1 ? '1 fatta' : `${done.length} fatte`}</summary><ul className="note-tasks__list">{done.map(row)}</ul></details>}
    {open && <TaskDialog note={open} team={team} onClose={() => setOpen(null)} onSave={next => { change(open, next); setOpen(null); }} />}
  </section>;
};
