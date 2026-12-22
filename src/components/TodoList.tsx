import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button, Dialog, Menu, TextField } from '../../components/ui';
import type { TodoItem, TodoKind } from '../domain/commercialStats';
import { followUpIn, type SnoozeUntil } from '../domain/followUp';
import '../styles/home.css';

export interface TodoListProps {
  /** null = not available; [] = nothing to do: renders nothing. */
  items: TodoItem[] | null;
  onOpen: (quoteId: string) => void;
  /** The three follow-up actions are absent when the server cannot keep reminders. */
  onSnooze?: (quoteId: string, until: SnoozeUntil) => void;
  onDone?: (quoteId: string) => void;
  onAddToCalendar?: (quoteId: string) => void;
  now?: Date;
}

const GROUPS: { kind: TodoKind; title: string }[] = [
  { kind: 'follow-up', title: 'Da richiamare' },
  { kind: 'expiring', title: 'Scadono entro 3 giorni' },
  { kind: 'undelivered', title: 'Email non consegnate' },
];

/** «Da fare» (#64): every row opens its quote; reminders can be postponed or closed in place. */
export const TodoList: React.FC<TodoListProps> = ({ items, onOpen, onSnooze, onDone, onAddToCalendar, now = new Date() }) => {
  const [picking, setPicking] = useState<{ quoteId: string; date: string } | null>(null);
  if (!items?.length) return null;
  const tomorrow = followUpIn(1, now);

  return <section className="home-section" aria-labelledby="home-todo-title">
    <h2 id="home-todo-title" className="home-h2">Da fare</h2>
    {GROUPS.map(group => {
      const rows = items.filter(item => item.kind === group.kind);
      if (!rows.length) return null;
      return <div key={group.kind} className="home-todo-group">
        <h3 className="home-todo-group__title">{group.title}</h3>
        <ul className="home-list">
          {rows.map(item => <li key={item.id} className="home-todo" data-overdue={item.overdue || undefined}>
            <button type="button" className="home-row home-todo__open" onClick={() => onOpen(item.quoteId)}>
              <span className="home-row__text">
                <span className="home-row__title">{item.clientName}</span>
                <span className="home-row__meta home-todo__label">{item.label}</span>
                {item.subject && <span className="home-row__meta">{item.subject}</span>}
              </span>
              <ChevronRight size={18} aria-hidden="true" className="home-row__chevron" />
            </button>
            {item.kind === 'follow-up' && onSnooze && onDone && <Menu label={`Altre azioni per il richiamo di ${item.clientName}`} items={[
              { id: 'done', label: 'Fatto', onSelect: () => onDone(item.quoteId) },
              { id: 'tomorrow', label: 'Rimanda a domani', onSelect: () => onSnooze(item.quoteId, 'tomorrow') },
              { id: '3d', label: 'Rimanda di 3 giorni', onSelect: () => onSnooze(item.quoteId, '3d') },
              { id: 'date', label: 'Rimanda: scegli la data', onSelect: () => setPicking({ quoteId: item.quoteId, date: tomorrow }) },
              ...(onAddToCalendar ? [{ id: 'ics', label: 'Aggiungi al calendario', separated: true, onSelect: () => onAddToCalendar(item.quoteId) }] : []),
            ]} />}
          </li>)}
        </ul>
      </div>;
    })}
    <Dialog open={!!picking} onClose={() => setPicking(null)} title="Quando lo richiami?" variant="sheet"
      footer={<>
        <Button variant="ghost" onClick={() => setPicking(null)}>Annulla</Button>
        <Button disabled={!picking || picking.date < tomorrow} onClick={() => { if (picking) onSnooze?.(picking.quoteId, picking.date); setPicking(null); }}>Rimanda</Button>
      </>}>
      {picking && <TextField label="Data" type="date" min={tomorrow} value={picking.date}
        onChange={event => setPicking({ ...picking, date: event.target.value })} />}
    </Dialog>
  </section>;
};

export default TodoList;
