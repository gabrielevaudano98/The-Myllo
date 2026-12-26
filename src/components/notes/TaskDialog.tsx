import React, { useRef, useState } from 'react';
import { Button, Dialog, Select, TextField } from '../../../components/ui';
import type { ClientNote } from '../../../types';
import type { NoteChange } from '../../domain/clientNotes';
import { followUpIn } from '../../domain/followUp';
import type { TeamMember } from '../../hooks/useTeam';

const DAYS = [['Oggi', 0], ['Domani', 1], ['Tra 7 giorni', 7]] as const;

/** When a task is due, by day or at an exact time, and who does it. Mounted only while open. */
export const TaskDialog: React.FC<{ note: ClientNote; team: readonly TeamMember[]; onClose: () => void; onSave: (change: NoteChange) => void }> = ({ note, team, onClose, onSave }) => {
  const [dueOn, setDueOn] = useState(note.dueOn ?? '');
  const [dueTime, setDueTime] = useState(note.dueTime ?? '');
  const [assignee, setAssignee] = useState(note.assignee ?? '');
  const field = useRef<HTMLInputElement>(null);
  const gone = note.assignee && !team.some(member => member.userId === note.assignee);
  return <Dialog open onClose={onClose} title={team.length ? 'Scadenza e persona' : 'Scadenza'} description={note.text || undefined} variant="sheet" initialFocus={field}
    footer={<>
      {note.dueOn && <Button className="note-due__remove" variant="ghost" onClick={() => onSave({ dueOn: null, dueTime: null, assignee: assignee || null })}>Togli scadenza</Button>}
      <Button variant="outline" onClick={onClose}>Annulla</Button>
      {/* A time alone means today. */}
      <Button onClick={() => onSave({ dueOn: dueOn || (dueTime ? followUpIn(0) : null), dueTime: dueTime || null, assignee: assignee || null })}>Salva</Button>
    </>}>
    <div className="note-due">
      <div className="note-due__when">
        <TextField ref={field} label="Giorno" type="date" value={dueOn} onChange={event => setDueOn(event.target.value)} />
        <TextField label="Ora" optional type="time" value={dueTime} onChange={event => setDueTime(event.target.value)} />
      </div>
      <div role="group" aria-label="Scadenze rapide" className="filter-chips">
        {DAYS.map(([label, days]) => { const day = followUpIn(days); return <button key={days} type="button" className="filter-chip" aria-pressed={dueOn === day} onClick={() => setDueOn(dueOn === day ? '' : day)}>{label}</button>; })}
      </div>
      {(team.length > 0 || gone) && <Select label="Chi la fa" value={assignee} onChange={event => setAssignee(event.target.value)}
        options={[{ value: '', label: 'Nessuno in particolare' }, ...team.map(member => ({ value: member.userId, label: member.isMe ? `${member.name} (tu)` : member.name })), ...(gone ? [{ value: note.assignee!, label: 'Non è più nell’impresa' }] : [])]} />}
    </div>
  </Dialog>;
};
