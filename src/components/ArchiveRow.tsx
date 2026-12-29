import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Bell, Check, ChevronDown, ChevronRight, CircleCheck, CircleX, Copy, Pencil, PencilLine, Search, Send, Trash2, UserRound, X } from 'lucide-react';
import { Button, IconButton, Menu, type MenuItem } from '../../components/ui';
import { SUBJECT_MAX } from '../domain/newQuote';
import { money, quoteLabel } from '../domain/quote';
import { displayDate, TYPE_LABELS } from '../domain/quoteArchive';
import type { Quote } from '../../types';
import { QuoteStatusChip } from './QuoteStatusChip';
import { canTransition, statusView, type QuoteStatusView } from '../domain/quoteLifecycle';
import { clientSituation, situationText, type ClientState, type PipelineData } from '../domain/clientPipeline';
import '../styles/registry.css';

/**
 * Shared building blocks of the client (#38) and quote (#39) archives and the client sheet:
 * one row anatomy, one search field, one compact select. Same look everywhere.
 */

export interface ArchiveRowProps {
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** Second meta line (e.g. quote count and last date for a client). */
  detail?: React.ReactNode;
  /** Right column: amount or count (tabular). */
  aside?: React.ReactNode;
  asideMeta?: React.ReactNode;
  /** Keeps the amount column and the place of `action` even when a row has none: every row lines up. */
  columns?: boolean;
  /** Decorative leading mark (initial), shown from 600px. */
  leading?: string;
  onOpen: () => void;
  /** Accessible name of the row button when the visible text is not enough. */
  openLabel?: string;
  menuLabel?: string;
  menuItems?: MenuItem[];
  /** One direct action beside the menu (the phone button of a client). */
  action?: React.ReactNode;
  data?: Record<`data-${string}`, string>;
  className?: string;
  /** The title is being changed in its place: the row does not open meanwhile. */
  titleEditor?: React.ReactNode;
}

/** The title of a quote, changed on its own row. Enter saves, Escape leaves it as it was. */
const TitleEditor: React.FC<{ quote: Quote; onSave: (subject: string) => Promise<boolean>; onClose: () => void }> = ({ quote, onSave, onClose }) => {
  const [title, setTitle] = useState(quote.subject ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { field.current?.focus(); field.current?.select(); }, []);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (state === 'saving') return;
    setState('saving');
    if (await onSave(title.trim()).catch(() => false)) onClose();
    else { setState('failed'); field.current?.focus(); }
  };
  return <form className="title-editor" onSubmit={event => { void save(event); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    {/* Titles longer than the limit exist already: they are not cut. */}
    <input ref={field} className="ui-input" aria-label="Titolo del preventivo" value={title} maxLength={Math.max(SUBJECT_MAX, quote.subject?.length ?? 0)}
      placeholder={'Preventivo ' + quoteLabel(quote)} autoComplete="off" enterKeyHint="done" readOnly={state === 'saving'}
      aria-invalid={state === 'failed' || undefined} onChange={event => setTitle(event.target.value)} />
    <IconButton type="submit" variant="primary" label="Salva titolo" icon={<Check size={20} />} disabled={state === 'saving'} />
    <IconButton label="Annulla" icon={<X size={20} />} onClick={onClose} />
    {state === 'failed' && <p role="alert" className="title-editor__error">Titolo non salvato. Riprova.</p>}
  </form>;
};

export const ArchiveRow: React.FC<ArchiveRowProps> = ({ title, meta, detail, aside, asideMeta, leading, onOpen, openLabel, menuLabel, menuItems, action, data, columns, className = '', titleEditor }) => {
  const hasMenu = !!menuItems?.length && !!menuLabel;
  const Main = titleEditor ? 'div' : 'button';
  return (
    <li className={`arch-row ${className}`} data-editing={titleEditor ? true : undefined} {...data}>
      <Main className="arch-row__main" {...(titleEditor ? {} : { type: 'button' as const, onClick: onOpen, 'aria-label': openLabel })}>
        {leading && <span className="arch-row__mark" aria-hidden="true">{leading.slice(0, 1)}</span>}
        <span className="arch-row__text">
          {/* Two lines at most, like the quote rows; the full name is in the accessible name and tooltip. */}
          {titleEditor ?? <span className="arch-row__title arch-clamp" title={typeof title === 'string' ? title : undefined}>{title}</span>}
          {meta && <span className="arch-row__meta">{meta}</span>}
          {detail && <span className="arch-row__meta arch-row__detail">{detail}</span>}
        </span>
        {(aside || asideMeta || columns) && <span className="arch-row__aside">
          {aside && <span className="arch-row__amount">{aside}</span>}
          {asideMeta && <span className="arch-row__meta">{asideMeta}</span>}
        </span>}
        {!hasMenu && <ChevronRight aria-hidden="true" size={18} className="arch-row__chevron" />}
      </Main>
      {columns ? <span className="arch-row__slot">{action}</span> : action}
      {hasMenu && <Menu label={menuLabel!} items={menuItems!} className="arch-row__menu" />}
    </li>
  );
};

export const ArchiveList: React.FC<{ children: React.ReactNode; label: string }> = ({ children, label }) => (
  <ul className="arch-list" aria-label={label}>{children}</ul>
);

export const ArchiveSearch: React.FC<{
  value: string; onChange: (v: string) => void; label: string; placeholder: string; id?: string;
  /** The field was opened by a button: the X, and Escape on an empty field, close it. */
  onClose?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
}> = ({ value, onChange, label, placeholder, id, onClose, inputRef }) => (
  <div className="arch-search">
    <Search aria-hidden="true" size={20} />
    <input ref={inputRef} id={id} type="search" className="ui-input" aria-label={label} placeholder={placeholder} value={value}
      autoComplete="off" spellCheck={false} enterKeyHint="search"
      onChange={event => onChange(event.target.value)}
      onKeyDown={event => { 
        if (event.key !== 'Escape' || (!value && !onClose)) return;
        event.preventDefault();
        if (value) onChange(''); else onClose?.();
      }} />
    {(value || onClose) && <button type="button" className="arch-search__clear" aria-label={onClose ? 'Chiudi la ricerca' : 'Svuota la ricerca'}
      onClick={() => { onChange(''); onClose?.(); }}><X aria-hidden="true" size={18} /></button>}
  </div>
);

/** Native select with a short visible prefix ("Ordina") and a complete accessible name. */
export function CompactSelect<T extends string>({ label, prefix, value, options, onChange, className = '' }: {
  label: string; prefix?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string;
}) {
  return (
    <label className={`arch-select ${className}`}>
      {prefix && <span className="arch-select__prefix" aria-hidden="true">{prefix}</span>}
      <select className="arch-select__control" aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" size={18} />
    </label>
  );
}

const subscribe = (query: string) => (notify: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const list = window.matchMedia(query);
  list.addEventListener('change', notify);
  return () => list.removeEventListener('change', notify);
};
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(subscribe(query), () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches, () => false);
}

/** Filter chips with counts: one tap, one filter. Empty ones are not shown (the chosen one stays). */
export function FilterChips<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string; count: number }[]; onChange: (value: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // Where the chips run off the screen, the chosen one is brought in (sideways only: the page keeps its place).
  useLayoutEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!chip || !row.current || row.current.scrollWidth <= row.current.clientWidth) return;
    row.current.scrollLeft += chip.getBoundingClientRect().left - row.current.getBoundingClientRect().left - (row.current.clientWidth - chip.offsetWidth) / 2;
  }, [value]);
  const shown = options.filter((option, index) => index === 0 || option.count > 0 || option.value === value);
  if (shown.length < 2) return null;
  return <div ref={row} role="group" aria-label={label} className="filter-chips archive__chips">
    {shown.map(option => <button key={option.value} type="button" className="filter-chip" data-filter={option.value} aria-pressed={value === option.value}
      onClick={() => onChange(option.value)}>{option.label} <span className="filter-chip__count">{option.count}</span></button>)}
  </div>;
}

export const quoteTitle = (q: Quote) => q.subject?.trim() || 'Preventivo ' + quoteLabel(q);

export interface QuoteEntry { quote: Quote; clientId: string; clientName: string }

/** Where one quote stands, in the words of the client list. */
function quoteState(quote: Quote, data: PipelineData | null | undefined) {
  const record = data?.records.get(quote.id);
  if (!data) return null;
  // «Togli dalla lista» is said beside the state: it does not hide it.
  const records = record?.archivedAt ? new Map(data.records).set(quote.id, { ...record, archivedAt: null }) : data.records;
  const situation = clientSituation({ quotes: [quote] }, { ...data, records });
  if (!situation) return null;
  // The dates have their own place in the row: a closed or unsent quote is said in one word.
  const { state } = situation;
  const byClient = situation.record?.statusBy === 'client' ? ' dal cliente' : '';
  const text = state === 'draft' ? 'Bozza' : state === 'accepted' ? 'Accettato' + byClient : state === 'rejected' ? 'Rifiutato' + byClient : situationText(situation);
  return { state, text, archived: !!record?.archivedAt };
}

/** The states with a coloured edge also have a sign, so the colour is never alone. */
const STATE_MARKS: Partial<Record<ClientState, React.ReactNode>> = {
  draft: <PencilLine aria-hidden="true" size={16} />,
  waiting: <Send aria-hidden="true" size={16} />,
  call: <Bell aria-hidden="true" size={16} />,
  accepted: <CircleCheck aria-hidden="true" size={16} />,
  rejected: <CircleX aria-hidden="true" size={16} />,
};

/**
 * Quote list. In the archive the rows speak the language of the client list, at every width;
 * `compact` is the panel of the client sheet, with the state under the amount.
 */
export const QuoteCollection: React.FC<{
  entries: QuoteEntry[];
  showClient?: boolean;
  label: string;
  onOpen: (entry: QuoteEntry) => void;
  onOpenClient?: (entry: QuoteEntry) => void;
  /** More on the client of the row, after «Apri cliente». */
  clientItems?: (entry: QuoteEntry) => MenuItem[];
  /** «Rinomina preventivo»: the title is changed on the row; false = not saved. */
  onRename?: (entry: QuoteEntry, subject: string) => Promise<boolean>;
  onDelete?: (entry: QuoteEntry) => void;
  /** «Duplica preventivo» (#54): a new draft for the same client, prices and rooms included. */
  onDuplicate?: (entry: QuoteEntry) => void;
  /** Slot quote-status (read only). */
  statuses?: Map<string, QuoteStatusView> | null;
  /** The client sheet names drafts too (no record = draft). */
  showDraft?: boolean;
  /** «Segna l’esito», «Ricordami di richiamare»: first in the menu. */
  extraItems?: (entry: QuoteEntry) => MenuItem[];
  /** Rows of a panel beside another one (client sheet). */
  compact?: boolean;
  /** Commercial data: the archive rows say the state in words. */
  data?: PipelineData | null;
  /** «Segna l’esito» beside a row whose quote waits for an answer. */
  onOutcome?: (entry: QuoteEntry) => void;
}> = ({ entries, showClient, label, onOpen, onOpenClient, clientItems, onRename, onDelete, onDuplicate, statuses, showDraft, extraItems, compact, data, onOutcome }) => {
  const [renaming, setRenaming] = useState<string | null>(null);
  const closeEditor = (id: string) => {
    setRenaming(null);
    // Back to the menu it was opened from.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-quote-id="${CSS.escape(id)}"] .arch-row__menu > button`)?.focus());
  };
  const chip = (q: Quote) => {
    const view = statuses?.get(q.id) ?? (showDraft && statuses ? statusView(null) : undefined);
    return view && (showDraft || view.status !== 'draft' || view.archived) ? <> <QuoteStatusChip view={view} size="sm" short={compact} /></> : null;
  };
  const items = (entry: QuoteEntry): MenuItem[] => {
    const about: MenuItem[] = showClient ? [
      ...(onOpenClient ? [{ id: 'client', label: 'Apri cliente', icon: <UserRound size={18} />, onSelect: () => onOpenClient(entry) }] : []),
      ...(clientItems?.(entry) ?? []),
    ] : [];
    const own: MenuItem[] = [
      ...(onRename ? [{ id: 'rename', label: 'Rinomina preventivo', icon: <Pencil size={18} />, onSelect: () => setRenaming(entry.quote.id) }] : []),
      ...(extraItems?.(entry) ?? []),
      ...(onDuplicate ? [{ id: 'duplicate', label: 'Duplica preventivo', icon: <Copy size={18} />, onSelect: () => onDuplicate(entry) }] : []),
      ...(onDelete ? [{ id: 'delete', label: 'Elimina preventivo', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, onSelect: () => onDelete(entry) }] : []),
    ];
    // Two names only where there are two things to tell apart.
    return about.length ? [...about.map(item => ({ ...item, group: entry.clientName })), ...own.map(item => ({ ...item, group: 'Preventivo' }))] : own;
  };
  return (
    <ArchiveList label={label}>
      {entries.map(entry => {
        const q = entry.quote;
        const title = quoteTitle(q);
        const titleEditor = onRename && renaming === q.id
          ? <TitleEditor quote={q} onSave={subject => onRename(entry, subject)} onClose={() => closeEditor(q.id)} /> : undefined;
        if (compact) return <ArchiveRow key={q.id} data={{ 'data-quote-id': q.id }} title={title} titleEditor={titleEditor}
          meta={<span className="spaced">{q.subject?.trim() && <span>{quoteLabel(q)}</span>}<span>{displayDate(q)}</span>{TYPE_LABELS[q.type] && <span className="client-sheet__type">{TYPE_LABELS[q.type]}</span>}</span>} aside={money(q.totalCost)} asideMeta={chip(q) ?? undefined}
          onOpen={() => onOpen(entry)} menuLabel={'Altre azioni per ' + title} menuItems={items(entry)} />;
        const status = quoteState(q, data);
        const view = statuses?.get(q.id);
        const meta = <span className="spaced">
          {status && <span className="client-state" data-state={status.state}>{STATE_MARKS[status.state]}{status.text}</span>}
          {status?.archived && <span>fuori lista</span>}
          {showClient && <span className="quote-row__client" title={entry.clientName}>{entry.clientName}</span>}
        </span>;
        return <ArchiveRow key={q.id} columns className="client-row quote-row" data={{ 'data-quote-id': q.id, ...(status && { 'data-state': status.state }) }} leading={entry.clientName} title={title} titleEditor={titleEditor} meta={meta}
          detail={<span className="quote-row__when"><span className="quote-row__number">{quoteLabel(q)}</span><span>{displayDate(q)}</span></span>}
          aside={money(q.totalCost)}
          asideMeta={<><span className="quote-row__type">{TYPE_LABELS[q.type]}</span><span className="quote-row__date spaced">{q.subject?.trim() && <><span>{quoteLabel(q)}</span>{' '}</>}<span>{displayDate(q).replace(` ${new Date().getFullYear()}`, '')}</span></span></>}
          onOpen={() => onOpen(entry)} menuLabel={'Altre azioni per ' + title} menuItems={items(entry)}
          action={onOutcome && view && canTransition(view.status, 'accepted')
            ? <Button variant="outline" className="quote-row__outcome" aria-label={'Com’è andata? ' + title} onClick={() => onOutcome(entry)}>Com’è andata?</Button>
            : undefined} />;
      })}
    </ArchiveList>
  );
};
