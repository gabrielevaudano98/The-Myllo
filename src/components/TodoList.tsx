import React, { useEffect, useRef, useState } from 'react';
import { Check, CircleCheck, Phone } from 'lucide-react';
import { Button, buttonClass, Dialog, Menu, TextField } from '../../components/ui';
import { todoRows, type TodoItem } from '../domain/commercialStats';
import { followUpIn, type SnoozeUntil } from '../domain/followUp';
import '../styles/home.css';

export interface TodoListProps {
  /** null = not available: renders nothing. [] = nothing to do: says so. */
  items: TodoItem[] | null;
  onOpen: (quoteId: string) => void;
  /** The three follow-up actions are absent when the server cannot keep reminders. */
  onSnooze?: (quoteId: string, until: SnoozeUntil) => void;
  onDone?: (quoteId: string) => void;
  onAddToCalendar?: (quoteId: string) => void;
  /** Phone of the client of a quote, for the call button on the row. */
  phoneOf?: (quoteId: string) => string | undefined;
  now?: Date;
}

/** Rows shown before «Mostra altri»: the rest of the home stays within reach. */
const VISIBLE = 3;

/** «Da fare» (#64, #220): one row per quote, most urgent first. Call and «Fatto» are in sight, the rest in the menu. */
export const TodoList: React.FC<TodoListProps> = ({ items, onOpen, onSnooze, onDone, onAddToCalendar, phoneOf, now = new Date() }) => {
  const [picking, setPicking] = useState<{ quoteId: string; date: string } | null>(null);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The new rows open above the button: move there, so keyboard and screen reader reach them.
  useEffect(() => { if (all) list.current?.querySelectorAll<HTMLElement>('.home-todo__open')[VISIBLE]?.focus(); }, [all]);
  if (!items) return null;
  const rows = todoRows(items, now);
  const tomorrow = followUpIn(1, now);
  const hidden = rows.length - VISIBLE;

  return <section className="home-section" aria-labelledby="home-todo-title">
    <h2 id="home-todo-title" className="home-h2">Da fare</h2>
    {!rows.length && <p className="home-todo-none"><CircleCheck size={20} aria-hidden="true" />Niente da fare oggi.</p>}
    {rows.length > 0 && <ul className="home-list" id="home-todo-list" ref={list}>
      {(all ? rows : rows.slice(0, VISIBLE)).map(row => {
        const phone = phoneOf?.(row.quoteId);
        const done = row.followUp ? onDone : undefined;
        return <li key={row.quoteId} className="home-todo" data-overdue={row.overdue || undefined}>
          <button type="button" className="home-row home-todo__open" onClick={() => onOpen(row.quoteId)}>
            <span className="home-row__text">
              <span className="home-row__title">{row.clientName}</span>
              <span className="home-todo__label">{row.reason}</span>
              {row.subject && <span className="home-row__meta">{row.subject}</span>}
            </span>
          </button>
          {row.followUp && onSnooze && <Menu label={`Altre azioni per il richiamo di ${row.clientName}`} items={[
            { id: 'tomorrow', label: 'Rimanda a domani', onSelect: () => onSnooze(row.quoteId, 'tomorrow') },
            { id: '3d', label: 'Rimanda di 3 giorni', onSelect: () => onSnooze(row.quoteId, '3d') },
            { id: 'date', label: 'Rimanda: scegli la data', onSelect: () => setPicking({ quoteId: row.quoteId, date: tomorrow }) },
            ...(onAddToCalendar ? [{ id: 'ics', label: 'Aggiungi al calendario', separated: true, onSelect: () => onAddToCalendar(row.quoteId) }] : []),
          ]} />}
          {(phone || done) && <div className="home-todo__actions">
            {phone && <a className={buttonClass('secondary', 'md')} href={'tel:' + phone.replace(/[^\d+]/g, '')}
              aria-label={`Chiama ${row.clientName}`}><Phone aria-hidden="true" size={18} />Chiama</a>}
            {done && <Button variant="outline" iconStart={<Check aria-hidden="true" size={18} />}
              aria-label={`Fatto: richiamo di ${row.clientName}`} onClick={() => done(row.quoteId)}>Fatto</Button>}
          </div>}
        </li>;
      })}
    </ul>}
    {hidden > 0 && <Button variant="ghost" className="home-more" aria-expanded={all} aria-controls="home-todo-list" onClick={() => setAll(!all)}>
      {all ? 'Mostra meno' : hidden === 1 ? 'Mostra un altro' : `Mostra altri ${hidden}`}</Button>}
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
