import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, BellPlus, CheckCheck, ContactRound, FilePlus2, FileText, MessageCircle, Phone, Plus, SearchX } from 'lucide-react';
import { Button, Dialog, EmptyState, type MenuItem } from '../../components/ui';
import type { Client, ClientInfo, Quote, QuoteType, QuoteTemplate } from '../../types';
import { CompactSelect, FilterChips, QuoteCollection, quoteTitle, useMediaQuery, type QuoteEntry } from '../components/ArchiveRow';
import { Choice } from '../components/Choice';
import { ListBar } from '../components/ListBar';
import { ClientMessageDialog } from '../components/ClientMessageDialog';
import { PhoneDialog, PhonePlus } from '../components/PhoneDialog';
import { readyMessages } from '../domain/clientMessages';
import { clientSituation } from '../domain/clientPipeline';
import { NewDrop, NewRow } from '../components/NewEntry';
import { NewQuoteDialog, type NewQuoteDraft, type NewQuoteTarget } from '../components/NewQuoteDialog';
import {
  archiveRows, filterSummary, hasFilters, hiddenFilterCount, NO_FILTERS, STATUS_FILTER_LABELS, type QuoteStatusFilter, PERIOD_LABELS, persistQuoteSort, plural, QUOTE_PERIODS, QUOTE_SORTS,
  readQuoteSort, readView, SORT_LABELS, TYPE_LABELS, writeView, type QuoteFilters, type QuoteSort, type QuoteTypeFilter,
} from '../domain/quoteArchive';
import { useNewDrop } from '../hooks/useNewDrop';
import { LIST_PAGE, useShownRows } from '../hooks/useShownRows';
import '../styles/registry.css';
import '../styles/clients.css';
import { useNotes, type ClientNotesSource } from '../hooks/useClientNotes';
import { useOnline } from '../hooks/useQuoteStatuses';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { FollowUpDialog, OutcomeDialog, StatusDialog, type CommercialTarget } from '../components/CommercialDialogs';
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
  /** «Rinomina preventivo» in the row; false = not saved. */
  onRenameQuote?: (clientId: string, quoteId: string, subject: string) => Promise<boolean>;
  onEditClient?: (clientId: string) => void;
  /** Saves a phone added from the row menu. */
  onUpdateClient?: (info: ClientInfo) => Promise<void> | void;
  /** Signs the ready messages of «Scrivi un messaggio». */
  companyName?: string;
  /** «Nuovo cliente» of the new-quote sheet: the full form, then back to that quote. */
  onNewClientForQuote?: (draft: NewQuoteDraft) => void;
  /** Notes given by a preview; absent = the ones of the account. */
  notes?: ClientNotesSource;
  onCreateQuote: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
}

const TYPE_OPTIONS: { value: QuoteTypeFilter; label: string }[] = [
  { value: 'all', label: 'Tutti i tipi' },
  ...(Object.keys(TYPE_LABELS) as QuoteType[]).map(value => ({ value, label: TYPE_LABELS[value] })),
];
const STATUS_FILTERS = Object.keys(STATUS_FILTER_LABELS) as QuoteStatusFilter[];

/** Dedicated quote archive (#39): search, type and period filters, real-date sort, direct creation. */
export const QuotesArchive: React.FC<QuotesArchiveProps> = ({ clients, searchTerm, setSearchTerm, scope, onOpenQuote, onOpenClient, onDeleteQuote, onDuplicateQuote, onRenameQuote, onEditClient, onUpdateClient, companyName, onNewClientForQuote, notes: givenNotes, onCreateQuote, commercial, onFollowUp, onOutcome }) => {
  const viewKey = `${scope || 'anon'}:quotes`;
  const [filters, setFiltersState] = useState<QuoteFilters>(() => readView(viewKey).filters ?? NO_FILTERS);
  const [sort, setSortState] = useState<QuoteSort>(() => readQuoteSort(scope));
  const [creating, setCreating] = useState(false);
  const setFilters = (next: QuoteFilters) => { setFiltersState(next); writeView(viewKey, { filters: next }); };
  const setSort = (next: QuoteSort) => { setSortState(next); persistQuoteSort(scope, next); };

  const { data, recorded, statuses, statusOf, remind, mark, canRemind } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  const notes = useNotes(givenNotes);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [statusFor, setStatusFor] = useState<CommercialTarget | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [writeTo, setWriteTo] = useState<{ info: ClientInfo; quote: Quote } | null>(null);
  const [phoneFor, setPhoneFor] = useState<ClientInfo | null>(null);
  const [quoteFor, setQuoteFor] = useState<{ id: string; name: string } | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const status = data ? filters.status ?? 'all' : 'all';
  const online = useOnline();
  const total = useMemo(() => clients.reduce((n, c) => n + c.quotes.length, 0), [clients]);
  // «Togli dalla lista» (#52): out of the list, still found by searching.
  const matching = useMemo(() => archiveRows(clients, searchTerm, { type: filters.type, period: filters.period }, sort)
    .filter(({ quote }) => searchTerm.trim() || !recorded?.records.get(quote.id)?.archivedAt), [clients, searchTerm, filters.type, filters.period, sort, recorded]);
  const rows = status !== 'all' ? matching.filter(({ quote }) => statusOf(quote.id) === status) : matching;
  const counts = useMemo(() => STATUS_FILTERS.map(value => ({ value, label: STATUS_FILTER_LABELS[value],
    count: value === 'all' ? matching.length : matching.filter(({ quote }) => statusOf(quote.id) === value).length })), [matching, statusOf]);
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
  const clearFilters = () => setFilters({ ...filters, type: 'all', period: 'all' });
  const targetOf = ({ quote, clientId, clientName }: QuoteEntry): CommercialTarget => ({ quoteId: quote.id, clientId, clientName, title: quoteTitle(quote) });
  const extraItems = (entry: QuoteEntry): MenuItem[] => {
    const now = statusOf(entry.quote.id);
    if (!now) return [];
    const target = targetOf(entry);
    const waiting = canTransition(now, 'accepted');
    return [
      ...(waiting ? [{ id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => setOutcomeFor(target) }] : []),
      ...(waiting && canRemind ? [{ id: 'remind', label: 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => setRemindFor(target) }] : []),
      { id: 'status', label: 'Cambia stato', icon: <ArrowLeftRight size={18} />, onSelect: () => setStatusFor(target) },
    ];
  };
  const clientItems = (entry: QuoteEntry): MenuItem[] => {
    const info = clients.find(client => client.info.id === entry.clientId)?.info;
    if (!info) return [];
    const phone = info.phone?.trim();
    return [
      ...(phone ? [{ id: 'call', label: 'Chiama', icon: <Phone size={18} />, href: 'tel:' + phone.replace(/[^\d+]/g, '') }]
        : onUpdateClient ? [{ id: 'phone', label: 'Aggiungi telefono', icon: <PhonePlus size={18} />, onSelect: () => setPhoneFor(info) }] : []),
      ...(phone || info.email?.trim() ? [{ id: 'write', label: 'Scrivi un messaggio', icon: <MessageCircle size={18} />, onSelect: () => setWriteTo({ info, quote: entry.quote }) }] : []),
      ...(onEditClient ? [{ id: 'edit-client', label: 'Modifica contatti', icon: <ContactRound size={18} />, onSelect: () => onEditClient(info.id) }] : []),
      { id: 'new-quote', label: 'Nuovo preventivo', icon: <FilePlus2 size={18} />, onSelect: () => setQuoteFor({ id: info.id, name: info.name }) },
    ];
  };
  const empty = total === 0;
  const narrowed = !!term || filtered;
  const found = plural(rows.length, 'preventivo', 'preventivi');
  const count = narrowed ? `${rows.length} di ${plural(total, 'preventivo', 'preventivi')}` : plural(total, 'preventivo', 'preventivi');
  const listRef = useRef<HTMLDivElement>(null);
  const { mounted, hidden, showMore } = useShownRows(viewKey, JSON.stringify([term, sort, filters, status]), rows.length, listRef);
  // One bar where there is room for it all; on narrow screens the order stays beside the count.
  // The open filters take 23rem from the page, and their count and the states need the rest.
  const wide = useMediaQuery(filtersOpen ? '(min-width: 1500px)' : '(min-width: 1024px)');
  const phone = useMediaQuery('(max-width: 599px)');
  const entry = useNewDrop(phone, empty);
  const narrowPhone = useMediaQuery('(max-width: 359px)');
  const create = () => setCreating(true);
  const order = <CompactSelect label="Ordina preventivi" prefix="Ordina" value={sort} onChange={setSort}
    options={QUOTE_SORTS.map(value => ({ value, label: SORT_LABELS[value] }))} />;

  return (
    <section className="archive clients quotes" aria-labelledby="quotes-archive-title">
      <header className="archive__head">
        <h1 id="quotes-archive-title" className="archive__title">Preventivi</h1>
        {!empty && !phone && <div className="archive__actions">
          <Button id="new-quote-action" size="lg" className="archive__cta" iconStart={<Plus aria-hidden="true" size={20} />} onClick={create}>Nuovo preventivo</Button>
        </div>}
      </header>

      {empty ? (
        <EmptyState icon={<FileText size={28} />} title={clients.length ? 'Nessun preventivo ancora' : 'Inizia dal primo preventivo'}
          description={clients.length
            ? 'Qui trovi tutti i preventivi, dal più recente. Per il primo scegli il cliente e il tipo di lavoro.'
            : 'Qui trovi tutti i preventivi. Per il primo basta il nome del cliente.'}
          action={<Button id="new-quote-action" onClick={create} iconStart={<Plus aria-hidden="true" size={18} />}>Crea il primo preventivo</Button>} />
      ) : <>
        <ListBar data={data} counts={counts} moreLabel="Mostra altri stati" searchTerm={searchTerm} setSearchTerm={setSearchTerm}
          searchLabel="Cerca per numero, titolo o cliente" placeholder={narrowPhone ? 'Cerca' : 'Titolo, cliente o numero'}
          active={hiddenCount} filtersOpen={filtersOpen} onFilters={() => setFiltersOpen(true)} order={wide && order}
          chips={data && <FilterChips label="Filtra per stato" value={status} options={counts}
            onChange={next => setFilters({ ...filters, status: next })} />} />
        {/* «Tutti» already counts them: said again only when the list is narrowed. */}
        <div className="archive__status" data-quiet={(wide && !!data && !narrowed) || undefined}>
          <p role="status" className="archive__count spaced"><span>{count}</span>
            {summary && summary.split(' · ').map(part => <span key={part}>{part}</span>)}
            {term && !online && <span data-testid="device-only">{DEVICE_ONLY_RESULTS}</span>}</p>
          {hiddenCount > 0 && <Button variant="ghost" className="clients__clear" onClick={clearFilters}>Togli filtri</Button>}
          {!wide && order}
        </div>
        {phone && <NewRow entry={entry} id="new-quote-action" label="Nuovo preventivo" onClick={create} />}
        {rows.length ? (
          <div ref={listRef} className="clients__list">
            <QuoteCollection entries={entries.slice(0, mounted)} showClient data={data} statuses={statuses} extraItems={extraItems} label="Elenco preventivi"
              onOutcome={entry => setOutcomeFor(targetOf(entry))}
              onOpen={entry => onOpenQuote(entry.quote.id, entry.clientId)}
              onOpenClient={onOpenClient ? entry => onOpenClient(entry.clientId) : undefined}
              clientItems={clientItems}
              onRename={onRenameQuote ? (entry, subject) => onRenameQuote(entry.clientId, entry.quote.id, subject) : undefined}
              onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.clientId, entry.quote) : undefined}
              onDelete={onDeleteQuote ? entry => onDeleteQuote(entry.clientId, entry.quote.id) : undefined} />
            <p className="sr-only" aria-live="polite">{hidden ? `Mostrati ${mounted} di ${found}` : ''}</p>
            {hidden > 0 && <div className="archive__more">
              <Button id="show-more-quotes" variant="outline" onClick={showMore}>{`Mostra altri (${Math.min(hidden, LIST_PAGE)} di ${hidden})`}</Button>
            </div>}
          </div>
        ) : (
          <EmptyState icon={<SearchX size={28} />}
            title={term ? `Nessun preventivo corrisponde a “${term}”` : 'Nessun preventivo con questi filtri'}
            description={term && filtered ? `Stai filtrando anche per ${summary.split(' · ').join(', ')}. Togli i filtri o cerca il nome del cliente.`
              : term ? 'Cerca per numero (es. 2026/12-7), titolo o nome del cliente.'
                : `Nessun preventivo per ${summary.split(' · ').join(', ')}.`}
            action={<Button variant="outline" onClick={term && !filtered ? () => setSearchTerm('') : reset}>{term && !filtered ? 'Cancella ricerca' : 'Mostra tutti'}</Button>} />
        )}
      </>}

      {phone && !empty && <NewDrop entry={entry} label="Nuovo preventivo" onClick={create} />}
      <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} variant="side" title="Filtra i preventivi" closeLabel="Chiudi i filtri"
        footer={<>
          {hiddenCount > 0 && <Button variant="outline" onClick={clearFilters}>Togli filtri</Button>}
          <Button onClick={() => setFiltersOpen(false)}>{rows.length ? 'Mostra ' + found : 'Chiudi'}</Button>
        </>}>
        <div className="clients__filters">
          {/* The list behind is out of reach of screen readers while this is open. */}
          <p role="status" className="sr-only">{count}</p>
          <Choice label="Tipo" value={filters.type} onChange={type => setFilters({ ...filters, type })} options={TYPE_OPTIONS} />
          <Choice label="Periodo" value={filters.period} onChange={period => setFilters({ ...filters, period })}
            options={QUOTE_PERIODS.map(value => ({ value, label: PERIOD_LABELS[value] }))} />
        </div>
      </Dialog>
      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} notes={notes}
        onRemind={canRemind ? (quoteId, on) => remind(quoteId, on, !!data?.records.get(quoteId)?.followUpOn) : undefined}
        onChange={onDuplicateQuote ? ({ quoteId, clientId }) => {
          const quote = clients.find(client => client.info.id === clientId)?.quotes.find(item => item.id === quoteId);
          if (quote && clientId) onDuplicateQuote(clientId, quote);
        } : undefined} />
      <StatusDialog target={statusFor} status={statusFor && statusOf(statusFor.quoteId)} onClose={() => setStatusFor(null)} onConfirm={mark} />
      <FollowUpDialog target={remindFor} onClose={() => setRemindFor(null)} onPick={(quoteId, on) => remind(quoteId, on)} />

      {writeTo && (() => {
        const situation = clientSituation({ quotes: [writeTo.quote] }, data);
        return <ClientMessageDialog name={writeTo.info.name} phone={writeTo.info.phone?.trim()} email={writeTo.info.email?.trim()} onClose={() => setWriteTo(null)}
          messages={readyMessages({ state: situation?.state, quoteTitle: quoteTitle(writeTo.quote), sentAt: situation?.record?.lastSentAt, address: writeTo.info.address, companyName })} />;
      })()}
      {phoneFor && onUpdateClient && <PhoneDialog client={phoneFor} onClose={() => setPhoneFor(null)} onSave={onUpdateClient} />}
      <NewQuoteDialog open={!!quoteFor} onClose={() => setQuoteFor(null)} fixedClient={quoteFor ?? undefined}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setQuoteFor(null); }} />
      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} clients={clients} onNewClient={onNewClientForQuote}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setCreating(false); }} />
    </section>
  );
};

export default QuotesArchive;
