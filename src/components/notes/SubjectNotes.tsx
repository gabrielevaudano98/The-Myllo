import React, { useCallback, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { Button, Dialog } from '../../../components/ui';
import { noteTasks, type NoteSubject } from '../../domain/clientNotes';
import { useNotes, useNotesAbout, type ClientNotesSource } from '../../hooks/useClientNotes';
import { useNotesPage } from '../../hooks/useNotesPage';
import { useTeam, type TeamMember } from '../../hooks/useTeam';
import { ClientNotes } from '../ClientNotes';
import '../../styles/clients.css';

export interface SubjectNotesProps {
  subject: NoteSubject;
  /** For fixtures: notes and people given instead of read. */
  notes?: ClientNotesSource;
  team?: readonly TeamMember[];
}

function useSubjectNotes({ subject, notes, team: givenTeam }: SubjectNotesProps) {
  const source = useNotesAbout(useNotes(notes), subject);
  const page = useNotesPage(subject, source);
  const ownTeam = useTeam(!givenTeam && source.available);
  const team = givenTeam ?? ownTeam;
  const nameOf = useCallback((userId: string) => team.find(member => member.userId === userId)?.name ?? 'Un collaboratore', [team]);
  return { source, page, team, nameOf };
}

/** The page of notes of a cantiere, inside its screen. */
export const SubjectNotes: React.FC<SubjectNotesProps> = props => <ClientNotes {...useSubjectNotes(props)} />;

/** «Note interne» in the header of a quote: the same page, in a dialog, so that nobody takes it for a part of the document. */
export const QuoteNotes: React.FC<SubjectNotesProps> = props => {
  const [open, setOpen] = useState(false);
  const view = useSubjectNotes(props);
  const { source, page } = view;
  if (!source.available || (!source.canWrite && !source.notes.some(note => note.text))) return null;
  const todo = noteTasks(source.notes).todo.length;
  return <>
    <Button variant="ghost" className="quote-notes" iconStart={<NotebookPen aria-hidden="true" size={18} />} onClick={() => setOpen(true)}>
      <span className="quote-notes__label">Note interne</span>{todo > 0 && <span className="quote-notes__count">{todo}<span className="sr-only"> da fare</span></span>}
    </Button>
    <Dialog open={open} onClose={() => { void page.flush(); setOpen(false); }} title="Note interne del preventivo" variant="sheet" size="wide"
      description="Restano nella tua impresa: non compaiono nel PDF e il cliente non le vede.">
      <ClientNotes {...view} embedded />
    </Dialog>
  </>;
};
