import { flushSync } from 'react-dom';
import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BellPlus, CheckCheck, ChevronRight, FilePlus2, FileUp, ListChecks, MessageCircle, Phone, Plus, Search, SearchX, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { Button, Dialog, EmptyState, Menu, type MenuItem } from '../../components/ui';
import type { Client, ClientInfo, Quote, QuoteType, QuoteTemplate } from '../../types';
import { ArchiveList, ArchiveRow, ArchiveSearch, CompactSelect, FilterChips, quoteTitle, useMediaQuery } from '../components/ArchiveRow';
import { ClientMessageDialog } from '../components/ClientMessageDialog';
import { FollowUpDialog, OutcomeDialog, type CommercialTarget } from '../components/CommercialDialogs';
import { PhoneDialog, PhonePlus } from '../components/PhoneDialog';
import { NewQuoteDialog, type NewQuoteTarget } from '../components/NewQuoteDialog';
import { SORT_OPTIONS, type SortOption as Sort } from '../domain/clientSort';
import { customerDescriptor, homonymIds } from '../domain/customer';
import { displayDate, plural, quoteDay, readView, TYPE_LABELS, writeView, type QuoteTypeFilter } from '../domain/quoteArchive';
import {
  activeFilterCount, clientCities, clientFilterSummary, filterClients, LAST_QUOTE, LAST_QUOTE_LABELS, NO_CLIENT_FILTERS, TASK_FILTER_LABELS, TASK_FILTERS, type ClientFilters,
} from '../domain/clientFilters';
import { readyMessages } from '../domain/clientMessages';
import { dueLabel, nextTasks, reachableNotes, type NextTask } from '../domain/clientNotes';
import { firstOfGroups, groupClients, GROUPING_LABELS, GROUPINGS, isGrouping, type Grouping } from '../domain/clientGroups';
import {
  CLIENT_FILTERS, clientSituations, countByFilter, filterByState, FILTER_LABELS, isClientFilter, situationText, sortByFollow,
  type ClientFilter, type ClientSituation,
} from '../domain/clientPipeline';
import { BASIS_LABELS } from '../domain/commercialStats';
import { money } from '../domain/quote';
import { useCrm } from '../contexts/CrmContext';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { useNotes, type ClientNotesSource } from '../hooks/useClientNotes';
import { useTeam, type TeamMember } from '../hooks/useTeam';
import { getPreference, setPreference } from '../services/preferences';
import { QuotesArchive } from './QuotesArchive';
import '../styles/registry.css';
import '../styles/clients.css';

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
  /** Saves a changed customer; without it a missing phone cannot be added from the list. */
  onUpdateClient?: (info: ClientInfo) => Promise<void> | void;
  onDeleteQuote?: (clientId: string, quoteId: string) => void;
  onDuplicateQuote?: (clientId: string, quote: Quote) => void;
  /** Direct quote creation (#39); without it the quote CTA is hidden. */
  onCreateQuote?: (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => Promise<void> | void;
  /** Account scope for archive preferences and the session view. */
  preferenceScope?: string | null;
  /** Signs the ready messages of «Scrivi». */
  companyName?: string;
  /** Notes and people given by a preview; absent = the ones of the account. */
  notes?: ClientNotesSource;
  team?: readonly TeamMember[];
}

const SORT_LABELS: Record<Sort, string> = {
  newest: 'Più recenti', oldest: 'Meno recenti', alphabetical: 'Nome A–Z', alphabetical_reverse: 'Nome Z–A', follow: 'Da seguire prima',
};

const latest = (c: Client) => c.quotes.reduce<Client['quotes'][number] | null>((best, q) => !best || quoteDay(q) > quoteDay(best) ? q : best, null);

const CLIENT_PAGE = 50;
const TYPE_OPTIONS: { value: QuoteTypeFilter; label: string }[] = [
  { value: 'all', label: 'Tutti i lavori' },
  ...(Object.keys(TYPE_LABELS) as QuoteType[]).map(value => ({ value, label: TYPE_LABELS[value] })),
];

/** Every answer in sight, one tap each. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const id = useId();
  return <div className="clients__filter" role="group" aria-labelledby={id}>
    <span id={id} className="clients__filter-name">{label}</span>
    <div className="clients__choices">
      {options.map(option => <button key={option.value} type="button" className="filter-chip" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>
  </div>;
}

interface ClientRowProps {
  client: Client;
  /** Absent = state unknown: the row says what it knows without it. */
  situation?: ClientSituation;
  /** Another client has the same name: the row adds town and contact to tell them apart. */
  homonym?: boolean;
  onQuote?: (id: string, name: string) => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
  onAddPhone?: (info: ClientInfo) => void;
  onWrite: (client: Client) => void;
  /** «Segna l’esito» of the quote the row is about; absent when nothing waits for an answer. */
  onOutcome?: (target: CommercialTarget) => void;
  onRemind?: (target: CommercialTarget) => void;
  /** The first thing to do for this client. */
  next?: NextTask;
}

/** Memoized: typing in the search keeps the rows that stay visible untouched. */
const ClientRow = memo<ClientRowProps>(({ client, situation, homonym, onQuote, onOpenClient, onDeleteClient, onAddPhone, onWrite, onOutcome, onRemind, next }) => {
  const { info, quotes } = client;
  const phone = info.phone?.trim();
  const tel = phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '';
  const waiting = situation?.quote && (situation.state === 'call' || situation.state === 'waiting') ? situation.quote : null;
  const sent: CommercialTarget | null = waiting && { quoteId: waiting.id, clientName: info.name, title: quoteTitle(waiting) };
  const items: MenuItem[] = [
    ...(onQuote ? [{ id: 'quote', label: 'Nuovo preventivo', icon: <FilePlus2 size={18} />, onSelect: () => onQuote(info.id, info.name) }] : []),
    ...(phone || info.email?.trim() ? [{ id: 'write', label: 'Scrivi un messaggio', icon: <MessageCircle size={18} />, onSelect: () => onWrite(client) }] : []),
    ...(sent && onOutcome ? [{ id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => onOutcome(sent) }] : []),
    ...(sent && onRemind ? [{ id: 'remind', label: situation!.state === 'call' ? 'Rimanda il richiamo' : 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => onRemind(sent) }] : []),
    { id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, onSelect: () => onDeleteClient(info.id) },
  ];
  const last = situation ? null : latest(client);
  // One line for where things stand, in words; the town after it. The phone is the button beside the row.
  const places = homonym ? customerDescriptor(info).split(' · ') : [info.city?.trim()].filter(Boolean);
  const history = quotes.length ? plural(quotes.length, 'preventivo', 'preventivi') : 'Nessun preventivo';
  const meta = <span className="spaced">
    {situation ? <span className="client-state" data-state={situation.state}>{situationText(situation)}</span> : <span>{history}</span>}
    {places.map(place => <span key={place}>{place}</span>)}
    {last && <span className="client-row__last">Ultimo {displayDate(last)}</span>}
  </span>;
  const due = next?.task.dueOn ? dueLabel(next.task.dueOn, undefined, next.task.dueTime ?? undefined) : null;
  // On a phone only what is for today or late: the rest is in the sheet.
  const task = next && <span className="client-row__task" data-due={next.due || undefined} data-tone={due?.tone}>
    <ListChecks aria-hidden="true" size={16} /><span className="sr-only">Attività: </span>
    <span className="client-row__task-text">{next.task.text.trim()}</span>
    {due && <span className="client-row__due" data-tone={due.tone}>{due.text}</span>}
  </span>;
  const amount = situation?.amount?.cents ? situation.amount : null;
  return <ArchiveRow columns className="client-row" data={{ 'data-client-id': info.id }} leading={info.name} title={info.name} meta={meta} detail={task || undefined}
    aside={amount ? money(amount.cents / 100) : undefined} asideMeta={amount ? BASIS_LABELS[amount.basis] : undefined}
    onOpen={() => onOpenClient(info.id)} menuLabel={'Altre azioni per ' + info.name} menuItems={items}
    action={tel ? <a className="arch-row__call" href={tel} aria-label={'Chiama ' + info.name}><Phone aria-hidden="true" size={20} /></a>
      : onAddPhone && <button type="button" className="arch-row__call client-row__add-phone" aria-label={'Aggiungi il telefono di ' + info.name} title="Aggiungi telefono" onClick={() => onAddPhone(info)}><PhonePlus /></button>} />;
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
  onCreateClient, onImportClients, onOpenClient, onDeleteClient, onUpdateClient, onCreateQuote, preferenceScope, commercial, onFollowUp, onOutcome, companyName, notes: givenNotes, team: givenTeam,
}) => {
  const [writeTo, setWriteTo] = useState<Client | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const [phoneFor, setPhoneFor] = useState<ClientInfo | null>(null);
  const [quoteFor, setQuoteFor] = useState<{ id: string; name: string } | null>(null);
  const viewKey = `${preferenceScope || 'anon'}:clients`;
  useLayoutEffect(() => {
    const saved = readView(viewKey).scroll;
    if (saved) window.scrollTo(0, saved);
    return () => { writeView(viewKey, { scroll: window.scrollY }); };
  }, [viewKey]);

  const { data, remind, mark, canRemind, canAssign } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  const ownTeam = useTeam(!givenTeam && canAssign);
  const team = givenTeam ?? ownTeam;
  const notes = useNotes(givenNotes);
  // From the whole archive: typing in the search must not rebuild them (rows are memoized).
  const everyone = clients ?? filteredClients;
  const situations = useMemo(() => clientSituations(everyone, data), [everyone, data]);
  const tasks = useMemo(() => notes.available ? nextTasks(reachableNotes(notes.notes, everyone)) : new Map<string, NextTask>(), [notes, everyone]);
  const [chosen, setChosen] = useState<ClientFilter>(() => {
    const saved = readView(viewKey).clientFilter;
    return isClientFilter(saved) ? saved : 'all';
  });
  const choose = (next: ClientFilter) => { setChosen(next); writeView(viewKey, { clientFilter: next }); };
  // Without commercial data there is nothing to filter or to order by.
  const filter = data ? chosen : 'all';
  const sort: Sort = !data && sortOption === 'follow' ? 'newest' : sortOption as Sort;
  const cities = useMemo(() => clientCities(everyone), [everyone]);
  const [picked, setPicked] = useState<ClientFilters>(() => readView(viewKey).clientFilters ?? NO_CLIENT_FILTERS);
  // A town that no client has any more (renamed, deleted) filters nothing.
  const filters = useMemo((): ClientFilters => ({
    ...picked, city: cities.some(city => city.value === picked.city) ? picked.city : '',
    // Without notes there is no way to choose it, nor to take it off.
    task: notes.available ? picked.task ?? 'all' : 'all',
  }), [picked, cities, notes.available]);
  const pick = (change: Partial<ClientFilters>) => { const next = { ...filters, ...change }; setPicked(next); writeView(viewKey, { clientFilters: next }); };
  const active = activeFilterCount(filters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const matching = useMemo(() => filterClients(filteredClients, filters, undefined, tasks), [filteredClients, filters, tasks]);
  const counts = useMemo(() => countByFilter(matching, situations), [matching, situations]);
  const list = useMemo(() => {
    const inState = filterByState(matching, situations, filter);
    return sort === 'follow' ? sortByFollow(inState, situations) : inState;
  }, [matching, situations, filter, sort]);
  // How to group is a habit, not a search: it stays on this device, per account.
  const groupKey = `myllo:clients-group:${preferenceScope || 'anon'}`;
  const [groupChoice, setGroupChoice] = useState<Grouping>(() => { const saved = getPreference(groupKey); return isGrouping(saved) ? saved : 'none'; });
  const grouping: Grouping = !data && groupChoice === 'state' ? 'none' : groupChoice;
  const chooseGrouping = (next: Grouping) => { setGroupChoice(next); setPreference(groupKey, next); };
  const groups = useMemo(() => groupClients(list, grouping, situations), [list, grouping, situations]);
  const showAll = () => { choose('all'); pick(NO_CLIENT_FILTERS); };

  // «Cerca» becomes the field; a search still on keeps it open on return.
  // Without the situations beside it («Stati e richiami» off) there is room for the field: it is always open.
  const crm = useCrm();
  const [searching, setSearching] = useState(!!searchTerm);
  const searchField = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const openSearch = () => { flushSync(() => setSearching(true)); searchField.current?.focus(); };
  const closeSearch = () => { flushSync(() => setSearching(false)); searchButton.current?.focus(); };

  const term = searchTerm.trim();
  const total = clients?.length ?? filteredClients.length;
  const count = list.length;
  const empty = total === 0 && !term;
  const summary = clientFilterSummary(filters, cities);
  const narrowed = !!term || active > 0 || filter !== 'all';
  const status = narrowed ? `${count} di ${plural(total, 'cliente', 'clienti')}` : plural(count, 'cliente', 'clienti');

  // Only the first PAGE matching rows are mounted (#49); search still filters every client.
  // Coming back from a client finds as many rows as before, or the saved scroll would point past the end.
  const [shown, setShown] = useState(() => readView(viewKey).shown ?? CLIENT_PAGE);
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listKey = JSON.stringify([term, sortOption, filter, filters, grouping]);
  const lastKey = useRef(listKey);
  useEffect(() => {
    if (lastKey.current === listKey) return;
    lastKey.current = listKey;
    setShown(CLIENT_PAGE);
    setFocusFrom(null);
  }, [listKey]);
  useEffect(() => { writeView(viewKey, { shown }); }, [viewKey, shown]);
  useEffect(() => {
    if (focusFrom === null) return;
    listRef.current?.querySelectorAll<HTMLElement>('.arch-row__main')[focusFrom]?.focus();
    setFocusFrom(null);
  }, [focusFrom]);
  const visible = useMemo(() => firstOfGroups(groups, shown), [groups, shown]);
  const mounted = Math.min(shown, count);
  const hidden = count - mounted;
  const showMore = () => { setFocusFrom(mounted); setShown(n => n + CLIENT_PAGE); };
  const onCreateQuoteFor = useMemo(() => onCreateQuote ? (id: string, name: string) => setQuoteFor({ id, name }) : undefined, [onCreateQuote]);
  const homonyms = useMemo(() => homonymIds(everyone.map(client => client.info)), [everyone]);
  const row = (client: Client) => <ClientRow key={client.info.id} client={client} situation={situations.get(client.info.id)} homonym={homonyms.has(client.info.id)} onQuote={onCreateQuoteFor}
    onOpenClient={onOpenClient} onDeleteClient={onDeleteClient} onAddPhone={onUpdateClient ? setPhoneFor : undefined}
    onWrite={setWriteTo} onOutcome={setOutcomeFor} onRemind={canRemind ? setRemindFor : undefined} next={tasks.get(client.info.id)} />;
  // One bar where there is room for it all; on narrow screens the order stays beside the count.
  // The open filters take 23rem from the page, and their count and the situations need the rest.
  const wide = useMediaQuery(filtersOpen ? '(min-width: 1500px)' : '(min-width: 1024px)');
  const phone = useMediaQuery('(max-width: 599px)');
  // Situations that run off the edge: an arrow says so and shows them.
  const bar = useRef<HTMLDivElement>(null);
  const [moreChips, setMoreChips] = useState(false);
  const chipRow = () => bar.current?.querySelector<HTMLElement>('.archive__chips');
  useEffect(() => {
    const row = chipRow();
    if (!row) { setMoreChips(false); return; }
    const measure = () => setMoreChips(row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    row.addEventListener('scroll', measure, { passive: true });
    return () => { observer.disconnect(); row.removeEventListener('scroll', measure); };
  }, [counts, data, empty]);
  const showMoreChips = () => { const row = chipRow(); row?.scrollBy({ left: row.clientWidth * .8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  // Scrolled past the first row, «Nuovo cliente» drops to the thumb; back at the top the drop flies home into the row.
  const newRow = useRef<HTMLButtonElement>(null);
  const drop = useRef<HTMLButtonElement>(null);
  const [dropState, setDropState] = useState<'home' | 'away' | 'returning'>('home');
  useEffect(() => {
    const node = newRow.current;
    if (!phone || !node) { setDropState('home'); return; }
    const observer = new IntersectionObserver(([entry]) => setDropState(now =>
      !entry.isIntersecting && entry.boundingClientRect.top < 0 ? 'away' : now === 'away' ? 'returning' : now));
    observer.observe(node);
    return () => observer.disconnect();
  }, [phone, empty]);
  // The row keeps moving under the finger: the drop follows its «+» until it lands.
  useLayoutEffect(() => {
    if (dropState !== 'returning') return;
    const aim = () => {
      const mark = newRow.current?.firstElementChild?.getBoundingClientRect();
      const node = drop.current;
      if (!mark || !node) return;
      node.style.setProperty('--home-x', `${mark.x + mark.width / 2 - (node.offsetLeft + node.offsetWidth / 2)}px`);
      node.style.setProperty('--home-y', `${mark.y + mark.height / 2 - (node.offsetTop + node.offsetHeight / 2)}px`);
    };
    aim();
    window.addEventListener('scroll', aim, { passive: true });
    return () => window.removeEventListener('scroll', aim);
  }, [dropState]);
  const order = <CompactSelect label="Ordina elenco" prefix="Ordina" value={sort} onChange={setSortOption}
    options={SORT_OPTIONS.filter(value => value !== 'follow' || data).map(value => ({ value, label: SORT_LABELS[value] }))} />;
  const announce = hidden ? `Mostrati ${mounted} di ${plural(count, 'cliente', 'clienti')}` : '';

  return (
    <section className="archive clients" aria-labelledby="clients-archive-title">
      <header className="archive__head">
        <h1 id="clients-archive-title" className="archive__title">Clienti</h1>
        {!empty && (!phone || onImportClients) && <div className="archive__actions">
          {!phone && <Button id="new-client-action" size="lg" className="archive__cta" iconStart={<Plus aria-hidden="true" size={20} />} onClick={onCreateClient}>Nuovo cliente</Button>}
          {onImportClients && <Menu label="Altre azioni sui clienti" items={[{ id: 'import', label: 'Importa clienti', icon: <FileUp size={18} />, onSelect: onImportClients }]} />}
        </div>}
      </header>

      {empty ? (
        <EmptyState icon={<Users size={28} />} title="Nessun cliente ancora"
          description="Qui trovi le persone e le aziende per cui prepari i preventivi, con i loro contatti."
          action={<Button id="new-client-action" iconStart={<Plus aria-hidden="true" size={18} />} onClick={onCreateClient}>Aggiungi il primo cliente</Button>}
          secondaryAction={onImportClients && <Button variant="outline" iconStart={<FileUp aria-hidden="true" size={18} />} onClick={onImportClients}>Importa clienti</Button>} />
      ) : <>
        <div className="clients__panel">
        <div ref={bar} className="clients__bar" data-searching={searching || !crm || undefined}>
          {data && <FilterChips label="Filtra per situazione" value={filter} onChange={choose}
            options={CLIENT_FILTERS.map(value => ({ value, label: FILTER_LABELS[value], count: counts[value] }))} />}
          <div className="clients__tools" data-more={moreChips || undefined}>
            {moreChips && <button type="button" className="clients__more" aria-label="Mostra altre situazioni" onClick={showMoreChips}><ChevronRight aria-hidden="true" size={20} /></button>}
            {searching || !crm
              ? <ArchiveSearch inputRef={searchField} value={searchTerm} onChange={setSearchTerm} onClose={crm ? closeSearch : undefined}
                label="Cerca cliente, città, telefono, oggetto o numero preventivo" placeholder="Nome, città o telefono" />
              : <Button ref={searchButton} variant="outline" className="clients__tool" iconStart={<Search aria-hidden="true" size={18} />} onClick={openSearch}><span>Cerca</span></Button>}
            <Button variant="outline" className="clients__tool" aria-haspopup="dialog" aria-expanded={filtersOpen} data-active={active > 0 || undefined}
              iconStart={<SlidersHorizontal aria-hidden="true" size={18} />} onClick={() => setFiltersOpen(true)}><span>Filtra</span>{active > 0 && <b className="clients__tool-count">{active}</b>}</Button>
            {wide && order}
          </div>
        </div>
        </div>
        {/* «Tutti» already counts them: said again only when the list is narrowed. */}
        <div className="archive__status" data-quiet={(wide && !!data && !narrowed) || undefined}>
          <p role="status" className="archive__count spaced"><span>{status}</span>{summary && <span>{summary}</span>}</p>
          {active > 0 && <Button variant="ghost" className="clients__clear" onClick={() => pick(NO_CLIENT_FILTERS)}>Togli filtri</Button>}
          {!wide && order}
        </div>
        {/* On a phone it is the first row, on the list itself: the title keeps its line. */}
        {phone && <button ref={newRow} type="button" id="new-client-action" className="clients__new" data-landing={dropState === 'returning' || undefined} onClick={onCreateClient}>
          <span className="clients__new-mark" aria-hidden="true"><Plus size={22} /></span>Nuovo cliente
        </button>}
        {count ? <div ref={listRef} className="clients__list">
          {visible.map(group => group.label ? <section key={group.key} className="clients__group" aria-label={group.label}>
            <h2 className="clients__group-title spaced"><span>{group.label}</span><span className="clients__group-count">{plural(group.total, 'cliente', 'clienti')}</span></h2>
            <ArchiveList label={'Clienti: ' + group.label}>{group.clients.map(row)}</ArchiveList>
          </section> : <ArchiveList key={group.key} label="Elenco clienti">{group.clients.map(row)}</ArchiveList>)}
          <p className="sr-only" aria-live="polite">{announce}</p>
          {hidden > 0 && <div className="archive__more">
            <Button id="show-more-clients" variant="outline" onClick={showMore}>{`Mostra altri (${Math.min(hidden, CLIENT_PAGE)} di ${hidden})`}</Button>
          </div>}
        </div> : !term ? (
          <EmptyState icon={<SearchX size={28} />} title={active ? 'Nessun cliente con questi filtri' : `Nessun cliente in «${FILTER_LABELS[filter]}»`}
            action={<Button variant="outline" onClick={showAll}>Mostra tutti</Button>} />
        ) : (
          <EmptyState icon={<SearchX size={28} />} title={`Nessun cliente corrisponde a “${term}”`}
            description={active || filter !== 'all' ? 'Stai cercando solo tra i clienti filtrati.' : 'Cerca per nome, città, telefono, email o numero di preventivo. Accenti e maiuscole non contano.'}
            action={active || filter !== 'all' ? <Button variant="outline" onClick={showAll}>Cerca in tutti</Button> : <Button variant="outline" onClick={() => setSearchTerm('')}>Cancella ricerca</Button>} />
        )}
      </>}

      {phone && !empty && <button ref={drop} type="button" className="clients__drop" data-state={dropState} onClick={onCreateClient}
        onAnimationEnd={event => { if (event.animationName === 'clients-return') setDropState(now => now === 'returning' ? 'home' : now); }}>
        <Plus aria-hidden="true" size={22} /><span>Nuovo cliente</span>
      </button>}
      <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} variant="side" title="Filtra i clienti" closeLabel="Chiudi i filtri"
        footer={<>
          {active > 0 && <Button variant="outline" onClick={() => pick(NO_CLIENT_FILTERS)}>Togli filtri</Button>}
          <Button onClick={() => setFiltersOpen(false)}>{count ? 'Mostra ' + plural(count, 'cliente', 'clienti') : 'Chiudi'}</Button>
        </>}>
        <div className="clients__filters">
          {/* The list behind is out of reach of screen readers while this is open. */}
          <p role="status" className="sr-only">{status}</p>
          {cities.length > 1 && <div className="clients__filter"><span className="clients__filter-name" aria-hidden="true">Città</span>
            <CompactSelect label="Città" value={filters.city} onChange={city => pick({ city })} options={[{ value: '', label: 'Tutte le città' }, ...cities]} /></div>}
          <Choice label="Lavoro" value={filters.type} onChange={type => pick({ type })} options={TYPE_OPTIONS} />
          <Choice label="Ultimo preventivo" value={filters.last} onChange={last => pick({ last })} options={LAST_QUOTE.map(value => ({ value, label: LAST_QUOTE_LABELS[value] }))} />
          {notes.available && <Choice label="Attività" value={filters.task ?? 'all'} onChange={task => pick({ task })} options={TASK_FILTERS.map(value => ({ value, label: TASK_FILTER_LABELS[value] }))} />}
          <Choice label="Raggruppa per" value={grouping} onChange={chooseGrouping} options={GROUPINGS.filter(value => value !== 'state' || data).map(value => ({ value, label: GROUPING_LABELS[value] }))} />
        </div>
      </Dialog>
      {writeTo && (() => {
        const situation = situations.get(writeTo.info.id);
        return <ClientMessageDialog name={writeTo.info.name} phone={writeTo.info.phone?.trim()} email={writeTo.info.email?.trim()} onClose={() => setWriteTo(null)}
          messages={readyMessages({ state: situation?.state, quoteTitle: situation?.quote && quoteTitle(situation.quote), sentAt: situation?.record?.lastSentAt, address: writeTo.info.address, companyName })} />;
      })()}
      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} />
      <FollowUpDialog target={remindFor} onClose={() => setRemindFor(null)}
        onPick={(quoteId, on, assignee) => remind(quoteId, on, !!data?.records.get(quoteId)?.followUpOn, assignee)}
        team={canAssign ? team : undefined} assignee={remindFor && data?.records.get(remindFor.quoteId)?.followUpAssignee} />
      {phoneFor && onUpdateClient && <PhoneDialog client={phoneFor} onClose={() => setPhoneFor(null)} onSave={async info => {
        await onUpdateClient(info);
        // The button that opened the dialog is now the call link of the same row.
        requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-client-id="${CSS.escape(info.id)}"] .arch-row__call`)?.focus());
      }} />}
      {onCreateQuote && <NewQuoteDialog open={!!quoteFor} onClose={() => setQuoteFor(null)} fixedClient={quoteFor ?? undefined}
        onCreate={async (target, type, subject, template) => { await onCreateQuote(target, type, subject, template); setQuoteFor(null); }} />}
    </section>
  );
};
