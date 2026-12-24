import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, FileUp, Mail, MessageCircle, Phone, Plus, SearchX, Trash2, Users } from 'lucide-react';
import { Button, EmptyState, Menu, type MenuItem } from '../../components/ui';
import type { Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { ArchiveList, ArchiveRow, ArchiveSearch, CompactSelect, FilterChips } from '../components/ArchiveRow';
import { NewQuoteDialog, type NewQuoteTarget } from '../components/NewQuoteDialog';
import { SORT_OPTIONS, type SortOption as Sort } from '../domain/clientSort';
import { customerDescriptor } from '../domain/customer';
import { displayDate, plural, quoteDay, readView, writeView } from '../domain/quoteArchive';
import {
  CLIENT_FILTERS, clientSituations, countByFilter, filterByState, FILTER_LABELS, isClientFilter, sortByFollow, STATE_LABELS,
  type ClientFilter, type ClientSituation,
} from '../domain/clientPipeline';
import { BASIS_LABELS } from '../domain/commercialStats';
import { money } from '../domain/quote';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { whatsappUrl } from '../services/shareLinks';
import { QuotesArchive } from './QuotesArchive';
import '../styles/registry.css';

interface DashboardProps extends CommercialOverrides {
  documents: boolean;
  setDocuments: (value: boolean) => void;
  onOpenQuote: (id: string, client: string) => void;
  /** Clients matching the search, already in the chosen order. */
  filteredClients: Client[];
  /** Every client of the account: totals, quote archive and the quote client picker. */
  clients?: Client[];
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  sortOption: string;
  setSortOption: (v: Sort) => void;
  onCreateClient: () => void;
  /** Import from a file; absent for those who cannot (only the Titolare can). */
  onImportClients?: () => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
  onDeleteQuote?: (clientId: string, quoteId: string) => void;
  onDuplicateQuote?: (clientId: string, quote: Quote) => void;
  /** Direct quote creation (#39); without it the quote CTA is hidden. */
  onCreateQuote?: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
  /** Account scope for archive preferences and the session view. */
  preferenceScope?: string | null;
}

const SORT_LABELS: Record<Sort, string> = {
  newest: 'Più recenti', oldest: 'Meno recenti', alphabetical: 'Nome A–Z', alphabetical_reverse: 'Nome Z–A', follow: 'Da seguire prima',
};

const latest = (c: Client) => c.quotes.reduce<Client['quotes'][number] | null>((best, q) => !best || quoteDay(q) > quoteDay(best) ? q : best, null);

const CLIENT_PAGE = 50;

interface ClientRowProps {
  client: Client;
  /** Absent = state unknown: the row says what it knows without it. */
  situation?: ClientSituation;
  onQuote?: (id: string, name: string) => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
}

/** Memoized: typing in the search keeps the rows that stay visible untouched. */
const ClientRow = memo<ClientRowProps>(({ client, situation, onQuote, onOpenClient, onDeleteClient }) => {
  const { info, quotes } = client;
  const phone = info.phone?.trim();
  const tel = phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '';
  const items: MenuItem[] = [
    ...(onQuote ? [{ id: 'quote', label: 'Nuovo preventivo', icon: <FilePlus2 size={18} />, onSelect: () => onQuote(info.id, info.name) }] : []),
    ...(phone ? [{ id: 'whatsapp', label: 'Scrivi su WhatsApp', icon: <MessageCircle size={18} />, onSelect: () => { window.open(whatsappUrl(phone, ''), '_blank', 'noopener,noreferrer'); } }] : []),
    ...(info.email?.trim() ? [{ id: 'mail', label: 'Scrivi email', icon: <Mail size={18} />, onSelect: () => { window.location.href = 'mailto:' + info.email.trim(); } }] : []),
    { id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, onSelect: () => onDeleteClient(info.id) },
  ];
  const last = situation ? null : latest(client);
  const meta = situation
    ? <span className="client-state"><span className="client-state__label" data-state={situation.state}>{STATE_LABELS[situation.state]}</span>
      {situation.next && <>{' '}<span className="client-state__next">{situation.next}</span></>}</span>
    : customerDescriptor(info);
  // The number is one tap away on the phone button: the row only adds the town (or what is missing).
  const detail = situation ? (phone ? info.city?.trim() : customerDescriptor(info))
    : quotes.length ? plural(quotes.length, 'preventivo', 'preventivi') + (last ? ' · ultimo ' + displayDate(last) : '') : 'Nessun preventivo';
  const amount = situation?.amount?.cents ? situation.amount : null;
  return <ArchiveRow data={{ 'data-client-id': info.id }} leading={info.name} title={info.name} meta={meta} detail={detail}
    aside={amount ? money(amount.cents / 100) : undefined} asideMeta={amount ? BASIS_LABELS[amount.basis] : undefined}
    onOpen={() => onOpenClient(info.id)} menuLabel={'Altre azioni per ' + info.name} menuItems={items}
    action={tel ? <a className="arch-row__call" href={tel} aria-label={'Chiama ' + info.name}><Phone aria-hidden="true" size={20} /></a> : undefined} />;
});
ClientRow.displayName = 'ClientRow';

export const Dashboard: React.FC<DashboardProps> = props => {
  if (props.documents) {
    return <QuotesArchive clients={props.clients ?? props.filteredClients} searchTerm={props.searchTerm} setSearchTerm={props.setSearchTerm}
      scope={props.preferenceScope} commercial={props.commercial} onFollowUp={props.onFollowUp} onOutcome={props.onOutcome} onOpenQuote={props.onOpenQuote} onOpenClient={props.onOpenClient}
      onDeleteQuote={props.onDeleteQuote} onDuplicateQuote={props.onDuplicateQuote} onCreateQuote={props.onCreateQuote ?? (() => {})} />;
  }
  return <ClientArchive {...props} />;
};

/** Client archive (#38): search, persistent sort, rows with contacts in a menu, distinct empty and no-results states. */
const ClientArchive: React.FC<DashboardProps> = ({
  filteredClients, clients, searchTerm, setSearchTerm, sortOption, setSortOption,
  onCreateClient, onImportClients, onOpenClient, onDeleteClient, onCreateQuote, preferenceScope, commercial,
}) => {
  const [quoteFor, setQuoteFor] = useState<{ id: string; name: string } | null>(null);
  const viewKey = `${preferenceScope || 'anon'}:clients`;
  useLayoutEffect(() => {
    const saved = readView(viewKey).scroll;
    if (saved) window.scrollTo(0, saved);
    return () => { writeView(viewKey, { scroll: window.scrollY }); };
  }, [viewKey]);

  const { data } = useCommercialActions({ commercial });
  // From the whole archive: typing in the search must not rebuild them (rows are memoized).
  const everyone = clients ?? filteredClients;
  const situations = useMemo(() => clientSituations(everyone, data), [everyone, data]);
  const [chosen, setChosen] = useState<ClientFilter>(() => {
    const saved = readView(viewKey).clientFilter;
    return isClientFilter(saved) ? saved : 'all';
  });
  const choose = (next: ClientFilter) => { setChosen(next); writeView(viewKey, { clientFilter: next }); };
  // Without commercial data there is nothing to filter or to order by.
  const filter = data ? chosen : 'all';
  const sort: Sort = !data && sortOption === 'follow' ? 'newest' : sortOption as Sort;
  const counts = useMemo(() => countByFilter(filteredClients, situations), [filteredClients, situations]);
  const list = useMemo(() => {
    const matching = filterByState(filteredClients, situations, filter);
    return sort === 'follow' ? sortByFollow(matching, situations) : matching;
  }, [filteredClients, situations, filter, sort]);

  const term = searchTerm.trim();
  const total = clients?.length ?? filteredClients.length;
  const count = list.length;
  const empty = total === 0 && !term;
  const status = term || filter !== 'all' ? `${count} di ${plural(total, 'cliente', 'clienti')}` : plural(count, 'cliente', 'clienti');

  // Only the first PAGE matching rows are mounted (#49); search still filters every client.
  const [shown, setShown] = useState(CLIENT_PAGE);
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setShown(CLIENT_PAGE); setFocusFrom(null); }, [term, sortOption, filter]);
  useEffect(() => {
    if (focusFrom === null) return;
    listRef.current?.querySelectorAll<HTMLElement>('.arch-row__main')[focusFrom]?.focus();
    setFocusFrom(null);
  }, [focusFrom]);
  const visible = useMemo(() => list.slice(0, shown), [list, shown]);
  const hidden = Math.max(0, count - visible.length);
  const showMore = () => { setFocusFrom(visible.length); setShown(n => n + CLIENT_PAGE); };
  const onCreateQuoteFor = useMemo(() => onCreateQuote ? (id: string, name: string) => setQuoteFor({ id, name }) : undefined, [onCreateQuote]);
  const rows = visible.map(client => <ClientRow key={client.info.id} client={client} situation={situations.get(client.info.id)} onQuote={onCreateQuoteFor}
    onOpenClient={onOpenClient} onDeleteClient={onDeleteClient} />);
  const announce = hidden ? `Mostrati ${visible.length} di ${plural(count, 'cliente', 'clienti')}` : '';

  return (
    <section className="archive" aria-labelledby="clients-archive-title">
      <header className="archive__head">
        <h1 id="clients-archive-title" className="archive__title">Clienti</h1>
        {!empty && <div className="archive__actions">
          <Button id="new-client-action" size="lg" className="archive__cta" iconStart={<Plus aria-hidden="true" size={20} />} onClick={onCreateClient}>Nuovo cliente</Button>
          {onImportClients && <Menu label="Altre azioni sui clienti" items={[{ id: 'import', label: 'Importa clienti', icon: <FileUp size={18} />, onSelect: onImportClients }]} />}
        </div>}
      </header>

      {empty ? (
        <EmptyState icon={<Users size={28} />} title="Nessun cliente ancora"
          description="Qui trovi le persone e le aziende per cui prepari i preventivi, con i loro contatti."
          action={<Button id="new-client-action" iconStart={<Plus aria-hidden="true" size={18} />} onClick={onCreateClient}>Aggiungi il primo cliente</Button>}
          secondaryAction={onImportClients && <Button variant="outline" iconStart={<FileUp aria-hidden="true" size={18} />} onClick={onImportClients}>Importa clienti</Button>} />
      ) : <>
        <div className="archive__toolbar">
          <ArchiveSearch value={searchTerm} onChange={setSearchTerm} label="Cerca cliente, città, telefono, oggetto o numero preventivo"
            placeholder="Nome, città o telefono" />
        </div>
        {data && <FilterChips label="Filtra per situazione" value={filter} onChange={choose}
          options={CLIENT_FILTERS.map(value => ({ value, label: FILTER_LABELS[value], count: counts[value] }))} />}
        <div className="archive__status">
          <p role="status" className="archive__count">{status}</p>
          <CompactSelect label="Ordina elenco" prefix="Ordina" value={sort} onChange={setSortOption}
            options={SORT_OPTIONS.filter(value => value !== 'follow' || data).map(value => ({ value, label: SORT_LABELS[value] }))} />
        </div>
        {count ? <div ref={listRef}>
          <ArchiveList label="Elenco clienti">{rows}</ArchiveList>
          <p className="sr-only" aria-live="polite">{announce}</p>
          {hidden > 0 && <div className="archive__more">
            <Button id="show-more-clients" variant="outline" onClick={showMore}>{`Mostra altri (${Math.min(hidden, CLIENT_PAGE)} di ${hidden})`}</Button>
          </div>}
        </div> : !term ? (
          <EmptyState icon={<SearchX size={28} />} title={`Nessun cliente in «${FILTER_LABELS[filter]}»`}
            action={<Button variant="outline" onClick={() => choose('all')}>Mostra tutti</Button>} />
        ) : (
          <EmptyState icon={<SearchX size={28} />} title={`Nessun cliente corrisponde a “${term}”`}
            description="Cerca per nome, città, telefono, email o numero di preventivo. Accenti e maiuscole non contano."
            action={<Button variant="outline" onClick={() => setSearchTerm('')}>Cancella ricerca</Button>} />
        )}
      </>}

      {onCreateQuote && <NewQuoteDialog open={!!quoteFor} onClose={() => setQuoteFor(null)} fixedClient={quoteFor ?? undefined}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setQuoteFor(null); }} />}
    </section>
  );
};
