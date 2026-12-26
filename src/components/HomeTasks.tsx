import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '../../components/ui';
import type { ClientNote } from '../../types';
import { TaskRow } from './notes/TaskRow';
import '../styles/clients.css';

/** The tasks of today and the late ones, inside «Da fare»; all the others are one tap away. */
export const HomeTasks: React.FC<{
  due: readonly ClientNote[];
  /** How many are still to do, with any deadline. */
  total: number;
  canWrite: boolean;
  clientName: (clientId: string) => string | undefined;
  onDone: (task: ClientNote) => void;
  onOpenClient: (clientId: string) => void;
  onOpenAll: () => void;
  now: Date;
}> = ({ due, total, canWrite, clientName, onDone, onOpenClient, onOpenAll, now }) => {
  if (!total) return null;
  return <section className="home-tasks" aria-labelledby="home-tasks-title">
    <div className="home-section-head">
      <h3 id="home-tasks-title" className="home-tasks__title">Attività</h3>
      <Button variant="ghost" onClick={onOpenAll} iconEnd={<ChevronRight size={18} aria-hidden="true" />}>{total === 1 ? 'Vedi quella aperta' : `Vedi tutte (${total})`}</Button>
    </div>
    {due.length > 0 ? <ul className="note-tasks__list">{due.map(task => <TaskRow key={task.id} task={task} clientName={clientName(task.clientId)} canWrite={canWrite} now={now}
      onDone={() => onDone(task)} onOpen={() => onOpenClient(task.clientId)} />)}</ul>
      : <p className="home-muted">Nessuna scade oggi.</p>}
  </section>;
};
