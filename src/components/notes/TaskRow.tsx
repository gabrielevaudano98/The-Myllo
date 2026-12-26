import React from 'react';
import { CalendarClock, CalendarPlus, UserRound } from 'lucide-react';
import type { ClientNote } from '../../../types';
import { dueLabel } from '../../domain/clientNotes';

export interface TaskRowProps {
  task: ClientNote;
  /** Whose task it is, where more than one client is shown. */
  clientName?: string;
  /** The quote or the cantiere it was written in. */
  place?: string | null;
  canWrite: boolean;
  /** Name of who does it. */
  who?: string;
  onDone: (done: boolean) => void;
  onOpen: () => void;
  onDue?: () => void;
  /** More than one person in the impresa: the same dialog also says who does it. */
  shared?: boolean;
  now?: Date;
}

/** One task: tick, what it is, when and who. The same in the sheet of a client, in the Home and in «Attività». */
export const TaskRow: React.FC<TaskRowProps> = ({ task, clientName, place, canWrite, who, onDone, onOpen, onDue, shared, now }) => {
  const due = task.dueOn && !task.doneAt ? dueLabel(task.dueOn, now, task.dueTime) : null;
  return <li className="note-task" data-done={task.doneAt ? '' : undefined}>
    <label className="note-line__check"><input type="checkbox" checked={!!task.doneAt} disabled={!canWrite} aria-label={`Fatta: ${task.text}`} onChange={event => onDone(event.target.checked)} /></label>
    <button type="button" className="note-task__open" title={task.text} onClick={onOpen}>
      <span className="note-task__text">{task.text}</span>
      {(clientName || place || due || who) && <span className="note-task__meta">
        {clientName && <span className="note-task__client">{clientName}</span>}
        {place && <span className="note-task__client">{place}</span>}
        {due && <span className="note-task__due" data-tone={due.tone}><CalendarClock aria-hidden="true" size={16} />{due.text}</span>}
        {who && <span className="note-task__due"><UserRound aria-hidden="true" size={16} />{who}</span>}
      </span>}
    </button>
    {canWrite && onDue && !task.doneAt && <button type="button" className="note-line__add-due" title={shared ? 'Scadenza e persona' : 'Scadenza'} aria-label={`Scadenza: ${task.text}`} onClick={onDue}>
      {task.dueOn ? <CalendarClock aria-hidden="true" size={20} /> : <CalendarPlus aria-hidden="true" size={20} />}
    </button>}
  </li>;
};
