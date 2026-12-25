import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, Phone } from 'lucide-react';
import { Button, buttonClass, Menu } from '../../components/ui';
import type { UpcomingDay, UpcomingRow } from '../domain/commercialStats';
import { followUpIn } from '../domain/followUp';
import '../styles/home.css';

export interface UpcomingDaysProps {
  /** Only days with something in them, the nearest first. */
  days: UpcomingDay[];
  onOpen: (quoteId: string) => void;
  /** Opens the date picker on the day already set. */
  onMove?: (quoteId: string, on: string) => void;
  onDone?: (quoteId: string) => void;
  onAddToCalendar?: (quoteId: string) => void;
  phoneOf?: (quoteId: string) => string | undefined;
  now: Date;
}

/** Days opened at a time. */
const STEP = 3;

/** Days in view when the person comes back from a quote opened here. Memory only, as for the section. */
let returnTo = 0;

const longDay = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const longDayYear = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayTitle = (on: string, now: Date) => {
  const text = (on.slice(0, 4) === followUpIn(0, now).slice(0, 4) ? longDay : longDayYear).format(new Date(`${on}T00:00:00Z`));
  return on === followUpIn(1, now) ? `Domani, ${text}` : text.charAt(0).toUpperCase() + text.slice(1);
};

/** What comes after today, by date (#220): closed at first, then more days as the person scrolls down or asks for them. */
export const UpcomingDays: React.FC<UpcomingDaysProps> = ({ days, onOpen, onMove, onDone, onAddToCalendar, phoneOf, now }) => {
  const [shown, setShown] = useState(() => returnTo);
  const list = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const focusDay = useRef<number | null>(null);
  /** The person is moving the page: the browser scrolls by itself too (Back, focus), and that asks for nothing. */
  const moving = useRef(false);
  const open = shown > 0;
  const left = days.length - shown;

  useEffect(() => { returnTo = 0; }, []);

  // Asked with the button: the new days open above it, so move there.
  useEffect(() => {
    if (focusDay.current === null) return;
    list.current?.children[focusDay.current]?.querySelector<HTMLElement>('.home-todo__open')?.focus();
    focusDay.current = null;
  }, [shown]);

  // Reaching the end of the list while scrolling down asks for more. Never under a focused button: it would move away.
  useEffect(() => {
    if (!open || left <= 0) return;
    let last = window.scrollY;
    const onScroll = () => {
      const down = window.scrollY > last;
      last = window.scrollY;
      const button = more.current;
      if (!moving.current || !down || !button || button === document.activeElement || button.closest('[inert]')) return;
      if (button.getBoundingClientRect().top < window.innerHeight) setShown(shown + STEP);
    };
    const onMove = () => { moving.current = true; };
    const gestures = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
    gestures.forEach(name => window.addEventListener(name, onMove, { passive: true }));
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      gestures.forEach(name => window.removeEventListener(name, onMove));
      window.removeEventListener('scroll', onScroll);
    };
  }, [open, left, shown]);

  if (!days.length) return null;

  const row = (item: UpcomingRow, on: string) => {
    const phone = phoneOf?.(item.quoteId);
    const actions = item.followUp ? [
      ...(onMove ? [{ id: 'move', label: 'Cambia data', onSelect: () => onMove(item.quoteId, on) }] : []),
      ...(onDone ? [{ id: 'done', label: 'Segna come fatto', onSelect: () => onDone(item.quoteId) }] : []),
      ...(onAddToCalendar ? [{ id: 'ics', label: 'Aggiungi al calendario', separated: true, onSelect: () => onAddToCalendar(item.quoteId) }] : []),
    ] : [];
    return <li key={item.quoteId} className="home-ahead__row">
      <button type="button" className="home-row home-todo__open" onClick={() => { returnTo = shown; onOpen(item.quoteId); }}>
        <span className="home-row__text">
          <span className="home-row__title">{item.clientName}</span>
          <span className="home-row__meta">{item.reason}{item.subject && ` · ${item.subject}`}</span>
        </span>
      </button>
      {phone && <a className={buttonClass('ghost', 'md', false, 'home-ahead__call')} href={'tel:' + phone.replace(/[^\d+]/g, '')}
        aria-label={`Chiama ${item.clientName}`}><Phone aria-hidden="true" size={18} /></a>}
      {actions.length > 0 && <Menu label={`Altre azioni per il richiamo di ${item.clientName}`} items={actions} />}
    </li>;
  };

  return <div className="home-ahead">
    <button type="button" className="home-ahead__toggle" aria-expanded={open} aria-controls="home-ahead-days" onClick={() => setShown(open ? 0 : STEP)}>
      <CalendarDays size={20} aria-hidden="true" />
      <span className="home-ahead__label">Prossimi giorni</span>
      <span className="home-tab__count">{days.reduce((sum, day) => sum + day.rows.length, 0)}</span>
      <ChevronDown size={20} aria-hidden="true" className="home-first__chevron" />
    </button>
    <div id="home-ahead-days" hidden={!open}>
      <div ref={list}>
        {days.slice(0, shown).map(day => <section key={day.on} className="home-ahead__day" aria-labelledby={`home-ahead-${day.on}`}>
          <h3 id={`home-ahead-${day.on}`}>{dayTitle(day.on, now)}</h3>
          <ul className="home-list">{day.rows.map(item => row(item, day.on))}</ul>
        </section>)}
      </div>
      {left > 0 && <Button ref={more} variant="ghost" className="home-more" onClick={() => { moving.current = false; focusDay.current = shown; setShown(shown + STEP); }}>
        {left === 1 ? 'Mostra un altro giorno' : 'Mostra altri giorni'}</Button>}
    </div>
  </div>;
};

export default UpcomingDays;
