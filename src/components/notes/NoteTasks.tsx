import React, { useState } from 'react';
import { CalendarClock, CalendarPlus, Plus, UserRound } from 'lucide-react';
import type { ClientNote } from '../../../types';
import { dueLabel, noteTasks } from '../../domain/clientNotes';
import type { NotesPage } from '../../domain/notesPage';
import type { ClientNotesSource } from '../../hooks/useClientNotes';
import { useNotesView } from '../../hooks/useNotesPage';
import type { TeamMember } from '../../hooks/useTeam';
import { TaskDialog } from './TaskDialog';

/** All the tasks written in the notes of a customer, in one place. The same rows: a tick here is a tick there. */
export const NoteTasks: React.FC<{ page: NotesPage; source: ClientNotesSource; team: readonly TeamMember[]; nameOf: (userId: string) => string }> = ({ page, source, team, nameOf }) => {
  const { lines } = useNotesView(page);
  const { canWrite } = source;
  const [text, setText] = useState('');
  const [open, setOpen] = useState<ClientNote | null>(null);
  const { todo, done } = noteTasks(lines);
  if (!source.available || (!canWrite && !todo.length && !done.length)) return null;

  const row = (task: ClientNote) => {
    const due = task.dueOn && !task.doneAt ? dueLabel(task.dueOn, Date.now(), task.dueTime) : null;
    const meta = <>
      {due && <span className="note-task__due" data-tone={due.tone}><CalendarClock aria-hidden="true" size={16} />{due.text}</span>}
      {task.assignee && <span className="note-task__due"><UserRound aria-hidden="true" size={16} />{nameOf(task.assignee)}</span>}
    </>;
    return <li key={task.id} className="note-task" data-done={task.doneAt ? '' : undefined}>
      <label className="note-line__check"><input type="checkbox" checked={!!task.doneAt} disabled={!canWrite} aria-label={`Fatta: ${task.text}`} onChange={event => page.change(task.id, { done: event.target.checked })} /></label>
      <button type="button" className="note-task__open" title={task.text} onClick={() => page.focusLine?.(task.id)}>
        <span className="note-task__text">{task.text}</span>
        {(due || task.assignee) && <span className="note-task__meta">{meta}</span>}
      </button>
      {canWrite && !task.doneAt && <button type="button" className="note-line__add-due" title={team.length ? 'Scadenza e persona' : 'Scadenza'} aria-label={`Scadenza: ${task.text}`} onClick={() => setOpen(task)}>
        {task.dueOn ? <CalendarClock aria-hidden="true" size={20} /> : <CalendarPlus aria-hidden="true" size={20} />}
      </button>}
    </li>;
  };

  return <section className="client-card note-tasks" aria-labelledby="note-tasks-title">
    <div className="note-tasks__head">
      <h2 id="note-tasks-title" className="client-sheet__info-title">Attività</h2>
      {todo.length > 0 && <span className="note-tasks__count">{todo.length === 1 ? '1 da fare' : `${todo.length} da fare`}</span>}
    </div>
    {todo.length > 0 ? <ul className="note-tasks__list">{todo.map(row)}</ul>
      : <p className="client-sheet__none">{done.length ? 'Tutto fatto.' : 'Qui trovi le cose da fare per questo cliente, anche quelle scritte nelle note.'}</p>}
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
    {open && <TaskDialog note={open} team={team} onClose={() => setOpen(null)} onSave={change => { page.change(open.id, change); setOpen(null); }} />}
  </section>;
};
