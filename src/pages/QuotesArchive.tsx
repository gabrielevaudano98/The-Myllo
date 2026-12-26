import React, { useLayoutEffect, useMemo, useState } from 'react';
import { BellPlus, CheckCheck, FileText, Plus, SearchX, SlidersHorizontal } from 'lucide-react';
import { Button, EmptyState, type MenuItem } from '../../components/ui';
import type { Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { ArchiveSearch, CompactSelect, FilterChips, QuoteCollection, quoteTitle, type QuoteEntry } from '../components/ArchiveRow';
import { NewQuoteDialog, type NewQuoteTarget } from '../components/NewQuoteDialog';
import {
  archiveRows, filterSummary, hasFilters, hiddenFilterCount, NO_FILTERS, STATUS_FILTER_LABELS, type QuoteStatusFilter, PERIOD_LABELS, persistQuoteSort, plural, QUOTE_PERIODS, QUOTE_SORTS,
  readQuoteSort, readView, SORT_LABELS, TYPE_LABELS, writeView, type QuoteFilters, type QuotePeriod, type QuoteSort, type QuoteTypeFilter,
} from '../domain/quoteArchive';
import '../styles/registry.css';
import { useOnline } from '../hooks/useQuoteStatuses';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { FollowUpDialog, OutcomeDialog, type CommercialTarget } from '../components/CommercialDialogs';
import { canTransition } from '../domain/quoteLifecycle';
import { DEVICE_ONLY_RESULTS } from '../domain/quoteIndex';

export interface QuotesArchiveProps extends CommercialOverrides {
  /** Every client of the account (unfiltered): rows, totals and the client picker. */
  clients: Client[];
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  /** Account scope for the sort preference and the session view (filters, scroll). */
  scope?: string | null;
  onOpenQuote: (quoteId: string, clientId: string) => void;
  onOpenClient?: (clientId: string) => void;
  onDeleteQuote?: (clientId: string, quoteId: string) => void;
  onDuplicateQuote?: (clientId: string, quote: Quote) => void;
  onCreateQuote: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
}

const TYPE_OPTIONS: { value: QuoteTypeFilter; label: string }[] = [
  { value: 'all', label: 'Tutti i tipi' },
  ...(Object.keys(TYPE_LABELS) as QuoteType[]).map(value => ({ value, label: TYPE_LABELS[value] })),
];
const STATUS_FILTERS = Object.keys(STATUS_FILTER_LABELS) as QuoteStatusFilter[];

/** Dedicated quote archive (#39): search, type and period filters, real-date sort, direct creation. */
export const QuotesArchive: React.FC<QuotesArchiveProps> = ({ clients, searchTerm, setSearchTerm, scope, onOpenQuote, onOpenClient, onDeleteQuote, onDuplicateQuote, onCreateQuote, commercial, onFollowUp, onOutcome }) => {
  const viewKey = `${scope || 'anon'}:quotes`;
  const [filters, setFiltersState] = useState<QuoteFilters>(() => readView(viewKey).filters ?? NO_FILTERS);
  const [sort, setSortState] = useState<QuoteSort>(() => readQuoteSort(scope));
  const [creating, setCreating] = useState(false);
  const setFilters = (next: QuoteFilters) => { setFiltersState(next); writeView(viewKey, { filters: next }); };
  const setSort = (next: QuoteSort) => { setSortState(next); persistQuoteSort(scope, next); };

  const { data, recorded, statuses, remind, mark, canRemind } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  const [open, setOpen] = useState(() => hiddenFilterCount(filters) > 0);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const status = data ? filters.status ?? 'all' : 'all';
  const statusOf = useMemo(() => data ? (id: string) => data.records.get(id)?.status ?? (data.partial ? null : 'draft' as const) : undefined, [data]);
  const online = useOnline();
  const total = useMemo(() => clients.reduce((n, c) => n + c.quotes.length, 0), [clients]);
  // «Togli dalla lista» (#52): out of the list, still found by searching.
  const matching = useMemo(() => archiveRows(clients, searchTerm, { type: filters.type, period: filters.period }, sort)
    .filter(({ quote }) => searchTerm.trim() || !recorded?.records.get(quote.id)?.archivedAt), [clients, searchTerm, filters.type, filters.period, sort, recorded]);
  const rows = statusOf && status !== 'all' ? matching.filter(({ quote }) => statusOf(quote.id) === status) : matching;
  const counts = STATUS_FILTERS.map(value => ({ value, label: STATUS_FILTER_LABELS[value],
    count: value === 'all' ? matching.length : matching.filter(({ quote }) => statusOf?.(quote.id) === value).length }));
  const entries: QuoteEntry[] = rows.map(({ client, quote }) => ({ quote, clientId: client.info.id, clientName: client.info.name }));

  // Returning from a quote restores the scroll position of this list (filters come from the session view).
  useLayoutEffect(() => {
    const saved = readView(viewKey).scroll;
    if (saved) window.scrollTo(0, saved);
    return () => { writeView(viewKey, { scroll: window.scrollY }); };
  }, [viewKey]);

  const term = searchTerm.trim();
  const active: QuoteFilters = { ...filters, status };
  const filtered = hasFilters(active);
  const summary = filterSummary(active);
  const hiddenCount = hiddenFilterCount(filters);
  const reset = () => { setFilters(NO_FILTERS); setSearchTerm(''); };
  const extraItems = (entry: QuoteEntry): MenuItem[] => {
    const view = statuses?.get(entry.quote.id);
    if (!view || !canTransition(view.status, 'accepted')) return [];
    const target = { quoteId: entry.quote.id, clientName: entry.clientName, title: quoteTitle(entry.quote) };
    return [
      { id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => setOutcomeFor(target) },
      ...(canRemind ? [{ id: 'remind', label: 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => setRemindFor(target) }] : []),
    ];
  };
  const count = !term && !filtered
    ? plural(total, 'preventivo', 'preventivi')
    : `${rows.length} di ${plural(total, 'preventivo', 'preventivi')}${summary ? ' · ' + summary : ''}`;
  const sortColumn = sort === 'client' ? 'client' : sort === 'amount' ? 'amount' : 'date';

  return (
    <section className="archive" aria-labelledby="quotes-archive-title">
      <header className="archive__head">
        <h1 id="quotes-archive-title" className="archive__title">Preventivi</h1>
        <Button id="new-quote-action" size="lg" className="archive__cta" iconStart={<Plus aria-hidden="true" size={20} />} onClick={() => setCreating(true)}>Nuovo preventivo</Button>
      </header>

      {total === 0 ? (
        <EmptyState icon={<FileText size={28} />} title={clients.length ? 'Nessun preventivo ancora' : 'Inizia dal primo preventivo'}
          description={clients.length
            ? 'Qui trovi tutti i preventivi, dal più recente. Per il primo scegli il cliente e il tipo di lavoro.'
            : 'Qui trovi tutti i preventivi. Per il primo basta il nome del cliente.'}
          action={<Button onClick={() => setCreating(true)} iconStart={<Plus aria-hidden="true" size={18} />} variant="outline">Crea il primo preventivo</Button>} />
      ) : <>
        <div className="archive__toolbar archive__toolbar--quotes">
          <ArchiveSearch value={searchTerm} onChange={setSearchTerm} label="Cerca per numero, oggetto o cliente" placeholder="Numero, oggetto o cliente" />
        </div>
        {data && <FilterChips label="Filtra per stato" value={status} options={counts}
          onChange={next => setFilters({ ...filters, status: next })} />}
        <div className="archive__status">
          <p role="status" className="archive__count">{count}{term && !online && <> · <span data-testid="device-only">{DEVICE_ONLY_RESULTS}</span></>}</p>
          <Button variant="ghost" aria-expanded={open} aria-controls="quote-filters" iconStart={<SlidersHorizontal aria-hidden="true" size={18} />}
            onClick={() => setOpen(value => !value)}>{hiddenCount ? `Filtri (${hiddenCount})` : 'Filtri'}</Button>
        </div>
        <div id="quote-filters" className="archive__filters" hidden={!open}>
          <CompactSelect label="Tipo di preventivo" value={filters.type} onChange={(type: QuoteTypeFilter) => setFilters({ ...filters, type })} options={TYPE_OPTIONS} />
          <CompactSelect label="Periodo" value={filters.period} onChange={(period: QuotePeriod) => setFilters({ ...filters, period })}
            options={QUOTE_PERIODS.map(value => ({ value, label: PERIOD_LABELS[value] }))} />
          <CompactSelect label="Ordina preventivi" prefix="Ordina" value={sort} onChange={setSort}
            options={QUOTE_SORTS.map(value => ({ value, label: SORT_LABELS[value] }))} />
          {(filtered || term) && <Button variant="ghost" onClick={reset}>Azzera filtri</Button>}
        </div>
        {rows.length ? (
          <QuoteCollection entries={entries} showClient statuses={statuses} extraItems={extraItems} label="Elenco preventivi" sortColumn={sortColumn}
            sortDirection={sort === 'oldest' || sort === 'client' ? 'ascending' : 'descending'}
            onOpen={entry => onOpenQuote(entry.quote.id, entry.clientId)}
            onOpenClient={onOpenClient ? entry => onOpenClient(entry.clientId) : undefined}
            onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.clientId, entry.quote) : undefined}
            onDelete={onDeleteQuote ? entry => onDeleteQuote(entry.clientId, entry.quote.id) : undefined} />
        ) : (
          <EmptyState icon={<SearchX size={28} />}
            title={term ? `Nessun preventivo corrisponde a “${term}”` : 'Nessun preventivo con questi filtri'}
            description={term && filtered ? `Stai filtrando anche per ${summary}. Togli i filtri o cerca il nome del cliente.`
              : term ? 'Cerca per numero (es. 2026/12-7), oggetto o nome del cliente.'
                : `Nessun preventivo per ${summary}.`}
            action={<Button variant="outline" onClick={term && !filtered ? () => setSearchTerm('') : reset}>{term && !filtered ? 'Cancella ricerca' : 'Mostra tutti'}</Button>} />
        )}
      </>}

      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} />
      <FollowUpDialog target={remindFor} onClose={() => setRemindFor(null)} onPick={(quoteId, on) => remind(quoteId, on)} />

      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} clients={clients}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setCreating(false); }} />
    </section>
  );
};

export default QuotesArchive;
