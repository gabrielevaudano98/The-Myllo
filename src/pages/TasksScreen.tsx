// «Attività» (route #/attivita): the tasks written in the notes of every client, by deadline.
import { useMemo, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { EmptyState, InlineStatus, SegmentedControl } from '../../components/ui';
import type { Client, ClientNote } from '../../types';
import { BackLink } from '../components/BackLink';
import { TaskDialog } from '../components/notes/TaskDialog';
import { TaskRow } from '../components/notes/TaskRow';
import { changeNote, noteTasks, taskGroups, type NoteChange } from '../domain/clientNotes';
import { useAllNotes, type ClientNotesSource } from '../hooks/useClientNotes';
import { useTeam, type TeamMember } from '../hooks/useTeam';
import '../styles/catalog.css';
import '../styles/clients.css';

export interface TasksScreenProps {
  clients: Client[];
  backLabel: string | null;
  onBack: () => void;
  onOpenClient: (clientId: string) => void;
  /** For fixtures: notes and people given instead of read. */
  notes?: ClientNotesSource;
  team?: readonly TeamMember[];
}

export function TasksScreen({ clients, backLabel, onBack, onOpenClient, notes, team: givenTeam }: TasksScreenProps) {
  const own = useAllNotes(!notes);
  const source = notes ?? own;
  const ownTeam = useTeam(!givenTeam);
  const team = givenTeam ?? ownTeam;
  const me = team.find(member => member.isMe)?.userId;
  const [whose, setWhose] = useState<'all' | 'mine'>('all');
  const [open, setOpen] = useState<ClientNote | null>(null);
  const names = useMemo(() => new Map(clients.map(({ info }) => [info.id, info.name])), [clients]);
  // A client in the trash takes its tasks along.
  const mine = whose === 'mine' && me;
  const { todo, done } = noteTasks(source.notes.filter(note => names.has(note.clientId) && (!mine || note.assignee === me)));
  const change = (task: ClientNote, next: NoteChange) => void source.save(changeNote(task, next), false);
  const row = (task: ClientNote) => <TaskRow key={task.id} task={task} clientName={names.get(task.clientId)} canWrite={source.canWrite} shared={team.length > 0}
    who={task.assignee && team.length ? team.find(member => member.userId === task.assignee)?.name ?? 'Un collaboratore' : undefined}
    onDone={value => change(task, { done: value })} onOpen={() => onOpenClient(task.clientId)} onDue={() => setOpen(task)} />;

  return <div className="catalog tasks-screen">
    {backLabel && <BackLink label={backLabel} onClick={onBack} />}
    <h1 className="catalog__title">Attività</h1>
    {me && <SegmentedControl label="Attività da mostrare" hideLabel value={whose} onChange={setWhose} options={[{ value: 'all', label: 'Di tutti' }, { value: 'mine', label: 'Assegnate a me' }]} />}
    {!source.available ? <InlineStatus tone="info">Le attività non sono disponibili adesso. Controlla la connessione e riprova.</InlineStatus>
      : !todo.length && !done.length ? <EmptyState icon={<ListChecks size={28} />} title={mine ? 'Nessuna attività assegnata a te' : 'Nessuna attività'}
        description="Le attività si scrivono nella scheda di un cliente. Qui le trovi tutte insieme, con quelle in scadenza per prime." />
      : <>
        {!todo.length && <p className="catalog__intro">Tutto fatto.</p>}
        {taskGroups(todo).map(group => <section key={group.id} className="catalog__group" aria-labelledby={`tasks-${group.id}`}>
          <h2 id={`tasks-${group.id}`}>{group.label}</h2>
          <ul className="client-card note-tasks__list">{group.tasks.map(row)}</ul>
        </section>)}
        {done.length > 0 && <details className="note-tasks__done"><summary>{done.length === 1 ? '1 fatta' : `${done.length} fatte`}</summary><ul className="client-card note-tasks__list">{done.slice(0, 50).map(row)}</ul></details>}
      </>}
    {open && <TaskDialog note={open} team={team} onClose={() => setOpen(null)} onSave={next => { change(open, next); setOpen(null); }} />}
  </div>;
}
