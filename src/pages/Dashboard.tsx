import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, Mail, Phone, Plus, SearchX, Trash2, Users } from 'lucide-react';
import { Button, EmptyState, type MenuItem } from '../../components/ui';
import type { Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { ArchiveList, ArchiveRow, ArchiveSearch, CompactSelect } from '../components/ArchiveRow';
import { NewQuoteDialog, type NewQuoteTarget } from '../components/NewQuoteDialog';
import { SORT_OPTIONS, type SortOption as Sort } from '../domain/clientSort';
import { customerDescriptor } from '../domain/customer';
import { displayDate, plural, quoteDay, readView, writeView } from '../domain/quoteArchive';
import { QuotesArchive } from './QuotesArchive';
import '../styles/registry.css';

interface DashboardProps {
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
  newest: 'Più recenti', oldest: 'Meno recenti', alphabetical: 'Nome A–Z', alphabetical_reverse: 'Nome Z–A',
};

const latest = (c: Client) => c.quotes.reduce<Client['quotes'][number] | null>((best, q) => !best || quoteDay(q) > quoteDay(best) ? q : best, null);

const CLIENT_PAGE = 50;

interface ClientRowProps {
  client: Client;
  onQuote?: (id: string, name: string) => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
}

/** Memoized: typing in the search keeps the rows that stay visible untouched. */
const ClientRow = memo<ClientRowProps>(({ client, onQuote, onOpenClient, onDeleteClient }) => {
  const { info, quotes } = client;
  const last = latest(client);
  const items: MenuItem[] = [
    ...(onQuote ? [{ id: 'quote', label: 'Nuovo preventivo', icon: <FilePlus2 size={18} />, onSelect: () => onQuote(info.id, info.name) }] : []),
    ...(info.phone?.trim() ? [{ id: 'call', label: 'Chiama', icon: <Phone size={18} />, onSelect: () => { window.location.href = 'tel:' + info.phone.replace(/[^\d+]/g, ''); } }] : []),
    ...(info.email?.trim() ? [{ id: 'mail', label: 'Scrivi email', icon: <Mail size={18} />, onSelect: () => { window.location.href = 'mailto:' + info.email.trim(); } }] : []),
    { id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, onSelect: () => onDeleteClient(info.id) },
  ];
  return <ArchiveRow data={{ 'data-client-id': info.id }} leading={info.name} title={info.name}
    meta={customerDescriptor(info)}
    detail={quotes.length ? plural(quotes.length, 'preventivo', 'preventivi') + (last ? ' · ultimo ' + displayDate(last) : '') : 'Nessun preventivo'}
    onOpen={() => onOpenClient(info.id)} menuLabel={'Altre azioni per ' + info.name} menuItems={items} />;
});
ClientRow.displayName = 'ClientRow';

export const Dashboard: React.FC<DashboardProps> = props => {
  if (props.documents) {
    return <QuotesArchive clients={props.clients ?? props.filteredClients} searchTerm={props.searchTerm} setSearchTerm={props.setSearchTerm}
      scope={props.preferenceScope} onOpenQuote={props.onOpenQuote} onOpenClient={props.onOpenClient}
      onDeleteQuote={props.onDeleteQuote} onDuplicateQuote={props.onDuplicateQuote} onCreateQuote={props.onCreateQuote ?? (() => {})} />;
  }
  return <ClientArchive {...props} />;
};

/** Client archive (#38): search, persistent sort, rows with contacts in a menu, distinct empty and no-results states. */
const ClientArchive: React.FC<DashboardProps> = ({
  filteredClients, clients, searchTerm, setSearchTerm, sortOption, setSortOption,
  onCreateClient, onOpenClient, onDeleteClient, onCreateQuote, preferenceScope,
}) => {
  const [quoteFor, setQuoteFor] = useState<{ id: string; name: string } | null>(null);
  const viewKey = `${preferenceScope || 'anon'}:clients`;
  useLayoutEffect(() => {
    const saved = readView(viewKey).scroll;
    if (saved) window.scrollTo(0, saved);
    return () => { writeView(viewKey, { scroll: window.scrollY }); };
  }, [viewKey]);

  const term = searchTerm.trim();
  const total = clients?.length ?? filteredClients.length;
  const count = filteredClients.length;
  const empty = total === 0 && !term;
  const status = term ? `${count} di ${plural(total, 'cliente', 'clienti')}` : plural(count, 'cliente', 'clienti');

  // Only the first PAGE matching rows are mounted (#49); search still filters every client.
  const [shown, setShown] = useState(CLIENT_PAGE);
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setShown(CLIENT_PAGE); setFocusFrom(null); }, [term, sortOption]);
  useEffect(() => {
    if (focusFrom === null) return;
    listRef.current?.querySelectorAll<HTMLElement>('.arch-row__main')[focusFrom]?.focus();
    setFocusFrom(null);
  }, [focusFrom]);
  const visible = useMemo(() => filteredClients.slice(0, shown), [filteredClients, shown]);
  const hidden = Math.max(0, count - visible.length);
  const showMore = () => { setFocusFrom(visible.length); setShown(n => n + CLIENT_PAGE); };
  const onCreateQuoteFor = useMemo(() => onCreateQuote ? (id: string, name: string) => setQuoteFor({ id, name }) : undefined, [onCreateQuote]);
  const rows = visible.map(client => <ClientRow key={client.info.id} client={client} onQuote={onCreateQuoteFor}
    onOpenClient={onOpenClient} onDeleteClient={onDeleteClient} />);
  const announce = hidden ? `Mostrati ${visible.length} di ${plural(count, 'cliente', 'clienti')}` : '';

  return (
    <section className="archive" aria-labelledby="clients-archive-title">
      <header className="archive__head">
        <h1 id="clients-archive-title" className="archive__title">Clienti</h1>
        {!empty && <Button id="new-client-action" size="lg" className="archive__cta" iconStart={<Plus aria-hidden="true" size={20} />} onClick={onCreateClient}>Nuovo cliente</Button>}
      </header>

      {empty ? (
        <EmptyState icon={<Users size={28} />} title="Nessun cliente ancora"
          description="Qui trovi le persone e le aziende per cui prepari i preventivi, con i loro contatti. Aggiungi il primo cliente per iniziare."
          action={<Button id="new-client-action" iconStart={<Plus aria-hidden="true" size={18} />} onClick={onCreateClient}>Aggiungi il primo cliente</Button>} />
      ) : <>
        <div className="archive__toolbar">
          <ArchiveSearch value={searchTerm} onChange={setSearchTerm} label="Cerca cliente, città, telefono, oggetto o numero preventivo"
            placeholder="Nome, città o telefono" />
        </div>
        <div className="archive__status">
          <p role="status" className="archive__count">{status}</p>
          <CompactSelect label="Ordina elenco" prefix="Ordina" value={sortOption as Sort} onChange={setSortOption}
            options={SORT_OPTIONS.map(value => ({ value, label: SORT_LABELS[value] }))} />
        </div>
        {count ? <div ref={listRef}>
          <ArchiveList label="Elenco clienti">{rows}</ArchiveList>
          <p className="sr-only" aria-live="polite">{announce}</p>
          {hidden > 0 && <div className="archive__more">
            <Button id="show-more-clients" variant="outline" onClick={showMore}>{`Mostra altri (${Math.min(hidden, CLIENT_PAGE)} di ${hidden})`}</Button>
          </div>}
        </div> : (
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
