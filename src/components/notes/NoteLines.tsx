import React from 'react';
import { CalendarClock, UserRound } from 'lucide-react';
import type { ClientNote, NoteMark, NoteRun } from '../../../types';
import { dueLabel } from '../../domain/clientNotes';

const TAGS: Record<NoteMark, 'strong' | 'em' | 'u' | 's' | 'mark'> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', highlight: 'mark' };
const Run = ({ run }: { run: NoteRun }) => {
  const text = (run.marks ?? []).reduce<React.ReactNode>((inner, mark) => React.createElement(TAGS[mark], null, inner), run.text);
  return run.link ? <a href={run.link} target="_blank" rel="noopener noreferrer">{text}</a> : <>{text}</>;
};

/** The page as it is read: by who cannot write, and while the editor is on its way. */
export const NoteLines: React.FC<{ lines: readonly ClientNote[]; nameOf: (userId: string) => string }> = ({ lines, nameOf }) => <div className="note-page">
  {lines.map(line => {
    const due = line.dueOn && !line.doneAt ? dueLabel(line.dueOn, Date.now(), line.dueTime) : null;
    const content = line.runs ? line.runs.map((run, index) => <Run key={index} run={run} />) : line.text;
    const Text = line.kind === 'heading' ? 'h3' : line.kind === 'subheading' ? 'h4' : 'p';
    return <div key={line.id} className="note-line" data-kind={line.kind} data-done={line.doneAt ? '' : undefined}>
      {line.kind === 'task' && <span className="note-line__check"><input type="checkbox" checked={!!line.doneAt} disabled aria-label={`Fatta: ${line.text || 'attività senza testo'}`} /></span>}
      <div className="note-line__body">
        <Text className="note-line__text">{content}{!line.text && <br />}</Text>
        {(due || line.assignee) && <div className="note-line__meta">
          {due && <span className="note-line__due" data-tone={due.tone}><CalendarClock aria-hidden="true" size={16} />{due.text}</span>}
          {line.assignee && <span className="note-line__due"><UserRound aria-hidden="true" size={16} />{nameOf(line.assignee)}</span>}
        </div>}
      </div>
    </div>;
  })}
</div>;
