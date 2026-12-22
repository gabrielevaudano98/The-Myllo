import React, { useLayoutEffect, useMemo, useState } from 'react';
import { FileText, Plus, SearchX } from 'lucide-react';
import { Button, EmptyState, SegmentedControl } from '../../components/ui';
import type { Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { ArchiveSearch, CompactSelect, QuoteCollection, type QuoteEntry } from '../components/ArchiveRow';
import { NewQuoteDialog, type NewQuoteTarget } from '../components/NewQuoteDialog';
import {
  archiveRows, filterSummary, hasFilters, NO_FILTERS, PERIOD_LABELS, persistQuoteSort, plural, QUOTE_PERIODS, QUOTE_SORTS,
  readQuoteSort, readView, SORT_LABELS, TYPE_LABELS, writeView, type QuoteFilters, type QuotePeriod, type QuoteSort, type QuoteTypeFilter,
} from '../domain/quoteArchive';
import '../styles/registry.css';
import { useOnline, useQuoteStatuses } from '../hooks/useQuoteStatuses';
import { DEVICE_ONLY_RESULTS } from '../domain/quoteIndex';

export interface QuotesArchiveProps {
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
  { value: 'all', label: 'Tutti' },
  ...(Object.keys(TYPE_LABELS) as QuoteType[]).map(value => ({ value, label: TYPE_LABELS[value] })),
];

/** Dedicated quote archive (#39): search, type and period filters, real-date sort, direct creation. */
export const QuotesArchive: React.FC<QuotesArchiveProps> = ({ clients, searchTerm, setSearchTerm, scope, onOpenQuote, onOpenClient, onDeleteQuote, onDuplicateQuote, onCreateQuote }) => {
  const viewKey = `${scope || 'anon'}:quotes`;
  const [filters, setFiltersState] = useState<QuoteFilters>(() => readView(viewKey).filters ?? NO_FILTERS);
  const [sort, setSortState] = useState<QuoteSort>(() => readQuoteSort(scope));
  const [creating, setCreating] = useState(false);
  const setFilters = (next: QuoteFilters) => { setFiltersState(next); writeView(viewKey, { filters: next }); };
  const setSort = (next: QuoteSort) => { setSortState(next); persistQuoteSort(scope, next); };

  const statuses = useQuoteStatuses();
  const online = useOnline();
  const total = useMemo(() => clients.reduce((n, c) => n + c.quotes.length, 0), [clients]);
  // «Togli dalla lista» (#52): out of the list, still found by searching.
  const rows = useMemo(() => archiveRows(clients, searchTerm, filters, sort)
    .filter(({ quote }) => searchTerm.trim() || !statuses?.get(quote.id)?.archived), [clients, searchTerm, filters, sort, statuses]);
  const entries: QuoteEntry[] = rows.map(({ client, quote }) => ({ quote, clientId: client.info.id, clientName: client.info.name }));

  // Returning from a quote restores the scroll position of this list (filters come from the session view).
  useLayoutEffect(() => {
    const saved = readView(viewKey).scroll;
    if (saved) window.scrollTo(0, saved);
    return () => { writeView(viewKey, { scroll: window.scrollY }); };
  }, [viewKey]);

  const term = searchTerm.trim();
  const filtered = hasFilters(filters);
  const summary = filterSummary(filters);
  const reset = () => { setFilters(NO_FILTERS); setSearchTerm(''); };
  const status = !term && !filtered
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
            ? 'Qui trovi tutti i preventivi, di ogni cliente, dal più recente. Crea il primo: scegli il cliente e il tipo di lavoro.'
            : 'Qui trovi tutti i preventivi. Crea il primo: il cliente lo aggiungi al volo, basta il nome.'}
          action={<Button onClick={() => setCreating(true)} iconStart={<Plus aria-hidden="true" size={18} />} variant="outline">Crea il primo preventivo</Button>} />
      ) : <>
        <div className="archive__toolbar archive__toolbar--quotes">
          <ArchiveSearch value={searchTerm} onChange={setSearchTerm} label="Cerca per numero, oggetto o cliente" placeholder="Numero, oggetto o cliente" />
          <SegmentedControl label="Tipo di preventivo" hideLabel className="archive__types" value={filters.type}
            onChange={type => setFilters({ ...filters, type })} options={TYPE_OPTIONS} />
          <div className="archive__selects">
            <CompactSelect label="Periodo" prefix="Periodo" value={filters.period} onChange={(period: QuotePeriod) => setFilters({ ...filters, period })}
              options={QUOTE_PERIODS.map(value => ({ value, label: PERIOD_LABELS[value] }))} />
            <CompactSelect label="Ordina preventivi" prefix="Ordina" value={sort} onChange={setSort}
              options={QUOTE_SORTS.map(value => ({ value, label: SORT_LABELS[value] }))} />
          </div>
        </div>
        <div className="archive__status">
          <p role="status" className="archive__count">{status}{term && !online && <> · <span data-testid="device-only">{DEVICE_ONLY_RESULTS}</span></>}</p>
          {(filtered || term) && rows.length > 0 && <Button variant="ghost" onClick={reset}>Azzera filtri</Button>}
        </div>
        {rows.length ? (
          <QuoteCollection entries={entries} showClient statuses={statuses} label="Elenco preventivi" sortColumn={sortColumn}
            sortDirection={sort === 'oldest' || sort === 'client' ? 'ascending' : 'descending'}
            onOpen={entry => onOpenQuote(entry.quote.id, entry.clientId)}
            onOpenClient={onOpenClient ? entry => onOpenClient(entry.clientId) : undefined}
            onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.clientId, entry.quote) : undefined}
            onDelete={onDeleteQuote ? entry => onDeleteQuote(entry.clientId, entry.quote.id) : undefined} />
        ) : (
          <EmptyState icon={<SearchX size={28} />}
            title={term ? `Nessun preventivo corrisponde a “${term}”` : 'Nessun preventivo con questi filtri'}
            description={term && filtered ? `Stai filtrando anche per ${summary}. Prova a togliere i filtri o a cercare il nome del cliente.`
              : term ? 'Cerca per numero (es. 2026/12-7), oggetto o nome del cliente.'
                : `Nessun preventivo per ${summary}. Allarga il periodo o scegli un altro tipo.`}
            action={<Button variant="outline" onClick={term && !filtered ? () => setSearchTerm('') : reset}>{term && !filtered ? 'Cancella ricerca' : 'Mostra tutti'}</Button>} />
        )}
      </>}

      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} clients={clients}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setCreating(false); }} />
    </section>
  );
};

export default QuotesArchive;
