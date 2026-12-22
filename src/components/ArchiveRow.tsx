import { isQuoteShell } from '../domain/quoteIndex';
import React, { useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { Menu, type MenuItem } from '../../components/ui';
import { money, quoteLabel } from '../domain/quote';
import { displayDate, TYPE_LABELS } from '../domain/quoteArchive';
import type { Quote } from '../../types';
import { QuoteStatusChip } from './QuoteStatusChip';
import type { QuoteStatusView } from '../domain/quoteLifecycle';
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
  /** Decorative leading mark (initial), shown from 600px. */
  leading?: string;
  onOpen: () => void;
  /** Accessible name of the row button when the visible text is not enough. */
  openLabel?: string;
  menuLabel?: string;
  menuItems?: MenuItem[];
  data?: Record<`data-${string}`, string>;
}

export const ArchiveRow: React.FC<ArchiveRowProps> = ({ title, meta, detail, aside, asideMeta, leading, onOpen, openLabel, menuLabel, menuItems, data }) => {
  const hasMenu = !!menuItems?.length && !!menuLabel;
  return (
    <li className="arch-row" {...data}>
      <button type="button" className="arch-row__main" onClick={onOpen} aria-label={openLabel}>
        {leading && <span className="arch-row__mark" aria-hidden="true">{leading.slice(0, 1)}</span>}
        <span className="arch-row__text">
          {/* Two lines at most, like the quote rows; the full name is in the accessible name and tooltip. */}
          <span className="arch-row__title arch-clamp" title={typeof title === 'string' ? title : undefined}>{title}</span>
          {meta && <span className="arch-row__meta">{meta}</span>}
          {detail && <span className="arch-row__meta arch-row__detail">{detail}</span>}
        </span>
        {(aside || asideMeta) && <span className="arch-row__aside">
          {aside && <span className="arch-row__amount">{aside}</span>}
          {asideMeta && <span className="arch-row__meta">{asideMeta}</span>}
        </span>}
        {!hasMenu && <ChevronRight aria-hidden="true" size={18} className="arch-row__chevron" />}
      </button>
      {hasMenu && <Menu label={menuLabel!} items={menuItems!} className="arch-row__menu" />}
    </li>
  );
};

export const ArchiveList: React.FC<{ children: React.ReactNode; label: string }> = ({ children, label }) => (
  <ul className="arch-list" aria-label={label}>{children}</ul>
);

export const ArchiveSearch: React.FC<{ value: string; onChange: (v: string) => void; label: string; placeholder: string; id?: string }> = ({ value, onChange, label, placeholder, id }) => (
  <div className="arch-search">
    <Search aria-hidden="true" size={20} />
    <input id={id} type="search" className="ui-input" aria-label={label} placeholder={placeholder} value={value}
      autoComplete="off" spellCheck={false} enterKeyHint="search"
      onChange={event => onChange(event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape' && value) { event.preventDefault(); onChange(''); } }} />
    {value && <button type="button" className="arch-search__clear" aria-label="Svuota la ricerca" onClick={() => onChange('')}><X aria-hidden="true" size={18} /></button>}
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

export const quoteTitle = (q: Quote) => q.subject?.trim() || 'Preventivo ' + quoteLabel(q);

export interface QuoteEntry { quote: Quote; clientId: string; clientName: string }

/**
 * Quote list: rows on phones and tablets, a real table from 980px (scannable columns).
 * `showClient` adds the client column/meta (archive); the client sheet omits it.
 */
export const QuoteCollection: React.FC<{
  entries: QuoteEntry[];
  showClient?: boolean;
  label: string;
  sortColumn?: 'date' | 'client' | 'amount';
  sortDirection?: 'ascending' | 'descending';
  onOpen: (entry: QuoteEntry) => void;
  onOpenClient?: (entry: QuoteEntry) => void;
  onDelete?: (entry: QuoteEntry) => void;
  /** «Duplica preventivo» (#54): a new draft for the same client, prices and rooms included. */
  onDuplicate?: (entry: QuoteEntry) => void;
  /** Slot quote-status (read only). Drafts show no chip: the list stays as in 0.0.3 until something is sent. */
  statuses?: Map<string, QuoteStatusView> | null;
}> = ({ entries, showClient, label, sortColumn, sortDirection = 'descending', onOpen, onOpenClient, onDelete, onDuplicate, statuses }) => {
  const chip = (q: Quote) => {
    const view = statuses?.get(q.id);
    return view && (view.status !== 'draft' || view.archived) ? <> <QuoteStatusChip view={view} size="sm" /></> : null;
  };
  const wide = useMediaQuery('(min-width: 980px)');
  const items = (entry: QuoteEntry): MenuItem[] => [
    ...(showClient && onOpenClient ? [{ id: 'client', label: 'Apri cliente', onSelect: () => onOpenClient(entry) }] : []),
    ...(onDuplicate && !isQuoteShell(entry.quote) ? [{ id: 'duplicate', label: 'Duplica preventivo', onSelect: () => onDuplicate(entry) }] : []),
    ...(onDelete ? [{ id: 'delete', label: 'Elimina preventivo', tone: 'danger' as const, separated: true, onSelect: () => onDelete(entry) }] : []),
  ];
  const sortOf = (column: 'date' | 'client' | 'amount') => sortColumn === column ? sortDirection : undefined;
  if (wide) return (
    <table className="arch-table">
      <caption className="sr-only">{label}</caption>
      <thead><tr>
        <th scope="col">Oggetto</th>
        {showClient && <th scope="col" aria-sort={sortOf('client')}>Cliente</th>}
        <th scope="col">Numero</th>
        <th scope="col" aria-sort={sortOf('date')}>Data</th>
        <th scope="col">Tipo</th>
        <th scope="col" className="arch-table__num" aria-sort={sortOf('amount')}>Importo</th>
        <th scope="col"><span className="sr-only">Azioni</span></th>
      </tr></thead>
      <tbody>{entries.map(entry => {
        const q = entry.quote;
        return <tr key={q.id} data-quote-id={q.id}>
          <td className="arch-table__title"><button type="button" onClick={() => onOpen(entry)}>{quoteTitle(q)}</button>{chip(q)}</td>
          {showClient && <td className="arch-table__wrap"><span className="arch-clamp" title={entry.clientName}>{entry.clientName}</span></td>}
          <td className="arch-table__nowrap">{quoteLabel(q)}</td>
          <td className="arch-table__nowrap">{displayDate(q)}</td>
          <td className="arch-table__type">{TYPE_LABELS[q.type] ?? ''}</td>
          <td className="arch-table__num">{money(q.totalCost)}</td>
          <td className="arch-table__menu"><Menu label={'Altre azioni per ' + quoteTitle(q)} items={items(entry)} /></td>
        </tr>;
      })}</tbody>
    </table>
  );
  return (
    <ArchiveList label={label}>
      {entries.map(entry => {
        const q = entry.quote;
        const when = [q.subject?.trim() ? quoteLabel(q) : '', displayDate(q)].filter(Boolean).join(' · ');
        // The client gets its own single line (ellipsis for very long names) so number and date stay readable.
        const status = chip(q);
        return <ArchiveRow key={q.id} data={{ 'data-quote-id': q.id }} title={quoteTitle(q)}
          meta={showClient ? <span className="arch-row__client" title={entry.clientName}>{entry.clientName}</span> : status ? <>{when}{status}</> : when}
          detail={showClient ? (status ? <>{when}{status}</> : when) : undefined}
          aside={money(q.totalCost)} asideMeta={TYPE_LABELS[q.type]} onOpen={() => onOpen(entry)}
          menuLabel={'Altre azioni per ' + quoteTitle(q)} menuItems={items(entry)} />;
      })}
    </ArchiveList>
  );
};
