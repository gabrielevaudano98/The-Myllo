import '../styles/registry.css';
import '../styles/clients.css';
import React, { useCallback, useState } from 'react';
import { ArrowLeftRight, BellPlus, Check, CheckCheck, ChevronRight, ContactRound, Copy, FilePlus2, FileText, MapPin, MessageCircle, Pencil, Phone, Plus, Send, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, buttonClass, EmptyState, IconButton, Menu, type MenuItem } from '../../components/ui';
import type { Cantiere, Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { compareQuotesNewest, money } from '../domain/quote';
import { clientSituation, situationText } from '../domain/clientPipeline';
import { BASIS_LABELS, commercialQuotes, sumByBasis } from '../domain/commercialStats';
import { canTransition } from '../domain/quoteLifecycle';
import { HeroArt } from '../components/HeroArt';
import { QuoteCollection, quoteTitle, useMediaQuery, type QuoteEntry } from '../components/ArchiveRow';
import { FollowUpDialog, OutcomeDialog, StatusDialog, type CommercialTarget } from '../components/CommercialDialogs';
import { NewQuoteDialog } from '../components/NewQuoteDialog';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';
import { BackLink } from '../components/BackLink';
import { CantiereList } from '../components/CantiereList';
import { ClientMessageDialog } from '../components/ClientMessageDialog';
import { ClientNotes } from '../components/ClientNotes';
import { ClientSections, type SheetSection } from '../components/ClientSections';
import { ClientStory } from '../components/ClientStory';
import { NoteTasks } from '../components/notes/NoteTasks';
import { useNotes, useNotesAbout, type ClientNotesSource } from '../hooks/useClientNotes';
import { useNotesPage, useNotesView } from '../hooks/useNotesPage';
import { useTeam, type TeamMember } from '../hooks/useTeam';
import { useWorkSites } from '../hooks/useWorkSites';
import { notePlace, noteTasks, reachableNotes } from '../domain/clientNotes';
import { cardFileName, clientCard } from '../domain/clientCard';
import { readyMessages } from '../domain/clientMessages';
import { clientStory } from '../domain/clientStory';
import { quotesOfSite } from '../domain/workSites';
import { mapsPlatform, mapsUrl } from '../domain/workSite';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { copyText } from '../services/shareLinks';
import { saveTextFile } from '../utils/downloadCsv';

interface ClientDetailsProps extends CommercialOverrides {
  client?: Client | null;
  onBack: () => void;
  /** Name of the place "back" returns to (default the client archive). */
  backLabel?: string;
  onEditClient: () => void;
  onCreateQuote: (type: QuoteType, subject?: string, template?: QuoteTemplate) => void | Promise<void>;
  onOpenQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
  /** «Elimina cliente» in the menu of the header; the caller asks for confirmation. */
  onDeleteClient?: () => void;
  onDuplicateQuote?: (quote: Quote) => void;
  onRenameQuote?: (quoteId: string, subject: string) => Promise<boolean>;
  /** A cantiere of this client, or the list where one is added. Absent: no «Cantieri» section. */
  onOpenSites?: (site?: Cantiere) => void;
  /** A cantiere by id, for a task written there. */
  onOpenSite?: (siteId: string) => void;
  /** Signs the ready messages of «Scrivi». */
  companyName?: string;
  /** Notes given by a preview; absent = the ones of the account. */
  notes?: ClientNotesSource;
  /** People given by a preview; absent = the ones of the impresa. */
  team?: readonly TeamMember[];
}

const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

/** Quotes shown before «Mostra tutti»: a condominio can have dozens. */
const QUOTES_SHOWN = 6;

/** The brush strokes of the brand mark, as on the home. */

/** Client sheet (#38): who and how to reach them, the one next step, the quotes, then the registry data. */
export const ClientDetails: React.FC<ClientDetailsProps> = ({ client, onBack, backLabel = 'Clienti', onEditClient, onCreateQuote, onOpenQuote, onDeleteQuote, onDeleteClient, onDuplicateQuote, onRenameQuote, onOpenSites, onOpenSite, companyName, notes, team: givenTeam, commercial, onFollowUp, onOutcome }) => {
  const [creating, setCreating] = useState(false);
  const [writing, setWriting] = useState(false);
  const [allQuotes, setAllQuotes] = useState(false);
  const [statusFor, setStatusFor] = useState<CommercialTarget | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const { data, statuses, statusOf, remind, mark, canRemind, canAssign } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  const allNotes = useNotes(notes);
  const subject = { clientId: client?.info.id ?? '' };
  const source = useNotesAbout(allNotes, subject);
  const page = useNotesPage(subject, source);
  const { lines } = useNotesView(page);
  const ownTeam = useTeam(!givenTeam && (source.available || canAssign));
  const team = givenTeam ?? ownTeam;
  const nameOf = useCallback((userId: string) => team.find(member => member.userId === userId)?.name ?? 'Un collaboratore', [team]);
  const wide = useMediaQuery('(min-width: 1100px)');
  if (!client) return null;
  const { info } = client;
  const phone = info.phone?.trim();
  const email = info.email?.trim();
  const quotes = [...client.quotes].sort(compareQuotesNewest);
  const unreadable = client.unreadableQuotes || [];
  const address = [info.address?.trim(), [info.zip?.trim(), info.city?.trim(), info.province?.trim() ? `(${info.province.trim()})` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  // A town alone is not a place to drive to.
  const platform = typeof navigator === 'undefined' ? 'web' : mapsPlatform(navigator.userAgent, navigator.maxTouchPoints);
  const maps = info.address?.trim() ? mapsUrl(address, platform) : null;
  const details: { label: string; value?: string; copied?: string }[] = [
    { label: 'Telefono', value: phone, copied: 'Telefono copiato' },
    { label: 'Email', value: email, copied: 'Email copiata' },
    { label: 'Indirizzo', value: address, copied: 'Indirizzo copiato' },
    { label: 'Partita IVA o codice fiscale', value: info.taxId?.trim(), copied: 'Codice copiato' },
  ].filter(item => item.value);
  const empty = !quotes.length && !unreadable.length;

  const situation = clientSituation(client, data);
  const current = situation?.quote ?? null;
  const step = situation && current && (situation.state === 'draft' || situation.state === 'waiting' || situation.state === 'call') ? situation.state : null;
  const targetOf = (quote: Quote): CommercialTarget => ({ quoteId: quote.id, clientId: info.id, clientName: info.name, title: quoteTitle(quote) });
  // Accepted and awaiting apart, and never one figure across different VAT bases.
  const sent = data ? commercialQuotes([client], data.records).filter(q => !q.record.archivedAt) : [];
  const totals = ([['Accettati', 'accepted'], ['In attesa', 'sent']] as const).map(([label, status]) => {
    const own = sent.filter(q => q.record.status === status);
    return { label, count: own.length, sums: sumByBasis(own) ?? [] };
  }).filter(total => total.sums.length);
  // With a next step the situation is said there, once.
  const about = [info.city?.trim(), situation && !step && situation.state !== 'none' ? situationText(situation) : ''].filter(Boolean);
  const clientItems: MenuItem[] = [
    ...(phone || email ? [{ id: 'card', label: 'Salva in rubrica', icon: <ContactRound size={18} />, onSelect: () => saveTextFile(cardFileName(info.name), clientCard(info), 'text/vcard;charset=utf-8') }] : []),
    { id: 'edit', label: 'Modifica contatti', icon: <Pencil size={18} />, onSelect: onEditClient },
    ...(onDeleteClient ? [{ id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger' as const, separated: true, onSelect: onDeleteClient }] : []),
  ];
  // A sum of one quote only repeats the row below it.
  const summed = sent.length > 1 && totals.length > 0;
  const next = situation ? situationText(situation) : '';
  const caller = current ? data?.records.get(current.id)?.followUpAssignee : null;
  const waitingOnly = step === 'waiting' && next.startsWith('Inviato');
  const extraItems = (entry: QuoteEntry): MenuItem[] => {
    const now = statusOf(entry.quote.id);
    if (!now) return [];
    const waiting = canTransition(now, 'accepted');
    return [
      ...(waiting ? [{ id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => setOutcomeFor(targetOf(entry.quote)) }] : []),
      ...(waiting && canRemind ? [{ id: 'remind', label: 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => setRemindFor(targetOf(entry.quote)) }] : []),
      { id: 'status', label: 'Cambia stato', icon: <ArrowLeftRight size={18} />, onSelect: () => setStatusFor(targetOf(entry.quote)) },
    ];
  };

  const reachable = reachableNotes(allNotes.notes, [client]);
  const elsewhere = reachable.filter(note => (note.quoteId || note.siteId) && note.kind === 'task');
  const story = clientStory(client, data, source.available ? [...lines, ...elsewhere] : []);
  const notesShown = source.available && (source.canWrite || lines.some(line => line.text));
  const sections: SheetSection[] = [
    ...(notesShown ? [{ id: 'note-tasks-title', label: 'Attività', count: noteTasks([...lines, ...elsewhere]).todo.length }] : []),
    { id: 'client-quotes-title', label: 'Preventivi', count: quotes.length + unreadable.length },
    ...(notesShown ? [{ id: 'client-notes-title', label: 'Note interne' }] : []),
    ...(story.length ? [{ id: 'client-story-title', label: 'Storia' }] : []),
    { id: 'client-info-title', label: 'Contatti' },
  ];
  const listed = allQuotes || quotes.length <= QUOTES_SHOWN ? quotes : quotes.slice(0, QUOTES_SHOWN);
  const copy = async (value: string, done: string) => { if (await copyText(value)) toast.success(done); else toast.error('Copia non riuscita. Tieni premuto sul testo per copiarlo.'); };

  // Beside the page where there is room, otherwise before the quotes: never at the bottom.
  const tasks = <NoteTasks key={info.id} page={page} source={source} team={team} nameOf={nameOf} elsewhere={{
    tasks: elsewhere,
    placeOf: note => notePlace(note, client.quotes) ?? '',
    onOpen: note => { if (note.quoteId) onOpenQuote(note.quoteId); else if (note.siteId) onOpenSite?.(note.siteId); },
  }} />;

  const history = <ClientStory key={'story' + info.id} events={story} onOpenQuote={onOpenQuote} />;

  return (
    <div className="archive client-sheet">
      <BackLink className="client-sheet__back" label={backLabel} onClick={onBack} />

      <header className="client-hero">
        <HeroArt />
        <div className="client-hero__who">
          <h1 className="archive__title client-sheet__name" title={info.name} data-long={info.name.length > 40 || undefined}>{info.name}</h1>
          {about.length > 0 && <p className="client-hero__about spaced">{about.map(text => <span key={text}>{text}</span>)}</p>}
        </div>
        {clientItems.length > 0 && <Menu className="client-hero__menu" label={'Altre azioni per ' + info.name} items={clientItems} />}
        <div className="client-sheet__actions">
          {phone ? <a className={buttonClass('outline', 'lg')} href={telHref(phone)}><Phone aria-hidden="true" size={20} />Chiama</a>
            : <Button variant="outline" size="lg" iconStart={<Phone aria-hidden="true" size={20} />} onClick={onEditClient}>Aggiungi telefono</Button>}
          {(phone || email) && <Button variant="outline" size="lg" iconStart={<MessageCircle aria-hidden="true" size={20} />} onClick={() => setWriting(true)}>Scrivi</Button>}
          {maps && <a className={buttonClass('outline', 'lg')} href={maps} aria-label="Apri in Mappe"
            {...(platform === 'android' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}><MapPin aria-hidden="true" size={20} />Mappe</a>}
        </div>
      </header>
      {!wide && <ClientSections sections={sections} />}

      <div className="client-sheet__body">
        <div className="client-sheet__main">
          {step && current && <section className="client-card client-next" data-state={step} aria-labelledby="client-next-title">
            <h2 id="client-next-title" className="client-next__label">Prossimo passo</h2>
            <p className="client-next__title">{waitingOnly ? 'Aspetta la risposta' : next}</p>
            {waitingOnly && <p className="client-next__since">{next}</p>}
            {step === 'call' && caller && team.length > 0 && <p className="client-next__since">Lo richiama {nameOf(caller)}</p>}
            <button type="button" className="client-next__quote" onClick={() => onOpenQuote(current.id)}>
              <span className="client-next__quote-text">
                <span>{quoteTitle(current)}</span>
                {situation!.amount?.cents ? <span className="client-next__amount"><strong className="tabular">{money(situation!.amount.cents / 100)}</strong> {BASIS_LABELS[situation!.amount.basis]}</span> : null}
              </span>
              <ChevronRight aria-hidden="true" size={18} />
            </button>
            {/* The call is made from the header: here is what comes after it, the outcome first. */}
            <div className="client-next__actions">
              {step === 'draft' ? <Button size="lg" iconStart={<Send aria-hidden="true" size={20} />} onClick={() => onOpenQuote(current.id)}>Completa e invia</Button>
                : <Button size="lg" iconStart={<CheckCheck aria-hidden="true" size={20} />} onClick={() => setOutcomeFor(targetOf(current))}>Segna l’esito</Button>}
              {step === 'waiting' && canRemind && <Button size="lg" variant="outline" iconStart={<BellPlus aria-hidden="true" size={20} />} onClick={() => setRemindFor(targetOf(current))}>Ricordami di richiamare</Button>}
              {step === 'call' && canRemind && <>
                <Button size="lg" variant="outline" iconStart={<BellPlus aria-hidden="true" size={20} />} onClick={() => setRemindFor(targetOf(current))}>Rimanda</Button>
                <Button size="lg" variant="outline" iconStart={<Check aria-hidden="true" size={20} />} onClick={() => remind(current.id, null)}>Già richiamato</Button>
              </>}
            </div>
          </section>}

          {!wide && tasks}

          <section className="client-card client-sheet__quotes" aria-labelledby="client-quotes-title">
            <div className="client-sheet__section-head">
              <h2 id="client-quotes-title" className="client-sheet__h2">Preventivi</h2>
              {!empty && <Button variant={step ? 'outline' : 'primary'} iconStart={<Plus aria-hidden="true" size={20} />} onClick={() => setCreating(true)}>Nuovo preventivo</Button>}
            </div>
            {summed && <dl className="client-sheet__totals">{totals.map(total => <div key={total.label}><dt>{total.label}</dt>{total.sums.map(sum => <dd key={sum.basis}><strong className="tabular">{money(sum.cents / 100)}</strong><span>{BASIS_LABELS[sum.basis]}</span></dd>)}</div>)}</dl>}
            {empty ? (
              <EmptyState headingLevel={3} icon={<FileText size={28} />} title={`Nessun preventivo per ${info.name}`}
                description="Scegli il tipo di lavoro e inserisci misure e lavorazioni. Il preventivo resta salvato anche senza rete."
                action={<Button iconStart={<FilePlus2 aria-hidden="true" size={18} />} onClick={() => setCreating(true)}>Crea preventivo</Button>} />
            ) : <>
              {quotes.length > 0 && <QuoteCollection label={'Preventivi di ' + info.name} showDraft compact extraItems={extraItems}
                entries={listed.map(quote => ({ quote, clientId: info.id, clientName: info.name }))} statuses={statuses}
                onOpen={entry => onOpenQuote(entry.quote.id)} onDelete={entry => onDeleteQuote(entry.quote.id)}
                onRename={onRenameQuote ? (entry, subject) => onRenameQuote(entry.quote.id, subject) : undefined}
                onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.quote) : undefined} />}
              {quotes.length > QUOTES_SHOWN && <Button variant="ghost" className="client-sheet__more" aria-expanded={allQuotes} onClick={() => setAllQuotes(value => !value)}>{allQuotes ? 'Mostra meno' : `Mostra tutti (${quotes.length})`}</Button>}
              {unreadable.length > 0 && <div className="client-sheet__unreadable">{unreadable.map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}</div>}
            </>}
          </section>

          <ClientNotes key={'notes' + info.id} page={page} source={source} team={team} nameOf={nameOf} />

          {onOpenSites && <ClientSites client={client} onOpen={onOpenSites} />}

          {!wide && history}
        </div>

        <div className="client-sheet__side">
        {wide && tasks}
        <section className="client-card client-sheet__info" aria-labelledby="client-info-title">
          <div className="client-sheet__info-head">
            <h2 id="client-info-title" className="client-sheet__info-title">Dati del cliente</h2>
            <Button id="edit-client-action" className="client-sheet__edit" variant="ghost" iconStart={<Pencil aria-hidden="true" size={18} />} onClick={onEditClient}>Modifica contatti</Button>
          </div>
          {details.length > 0 ? <dl className="client-sheet__details">
            {details.map(item => <div key={item.label}><dt>{item.label}</dt><dd><span>{item.value}</span>
              <IconButton className="client-sheet__copy" label={'Copia ' + item.label.toLocaleLowerCase('it-IT').replace('partita iva', 'partita IVA')} icon={<Copy aria-hidden="true" size={18} />} onClick={() => void copy(item.value!, item.copied!)} /></dd></div>)}
          </dl> : <p className="client-sheet__none">Nessun telefono o email. Aggiungili per chiamare il cliente e inviargli i preventivi.</p>}
        </section>
        {wide && history}
        </div>
      </div>

      {writing && <ClientMessageDialog name={info.name} phone={phone} email={email} onClose={() => setWriting(false)}
        messages={readyMessages({ state: situation?.state, quoteTitle: current && quoteTitle(current), sentAt: situation?.record?.lastSentAt, address: info.address, companyName })} />}
      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} notes={allNotes}
        onRemind={canRemind ? (quoteId, on) => remind(quoteId, on, !!data?.records.get(quoteId)?.followUpOn) : undefined}
        onChange={onDuplicateQuote ? ({ quoteId }) => {
          const quote = client.quotes.find(item => item.id === quoteId);
          if (quote) onDuplicateQuote(quote);
        } : undefined} />
      <StatusDialog target={statusFor} status={statusFor && statusOf(statusFor.quoteId)} onClose={() => setStatusFor(null)} onConfirm={mark} />
      <FollowUpDialog target={remindFor} onClose={() => setRemindFor(null)}
        // Moving an existing reminder counts as «Rimanda».
        onPick={(quoteId, on, assignee) => remind(quoteId, on, !!data?.records.get(quoteId)?.followUpOn, assignee)}
        team={canAssign ? team : undefined} assignee={remindFor && data?.records.get(remindFor.quoteId)?.followUpAssignee} />
      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} fixedClient={{ id: info.id, name: info.name }}
        onCreate={async (_target, type, subject, template) => { await onCreateQuote(type, subject, template); setCreating(false); }} />
    </div>
  );
};
/** Cantieri of the client (#62). Nothing while they are read, or on a server without them. */
function ClientSites({ client, onOpen }: { client: Client; onOpen: (site?: Cantiere) => void }) {
  const sites = useWorkSites();
  const mine = sites.sites.filter(site => site.clientId === client.info.id);
  if (sites.state === 'loading' && !mine.length) return null;
  return <CantiereList sites={mine} state={sites.state} fresh={sites.fresh} quiet
    quoteCounts={Object.fromEntries(mine.map(site => [site.id, quotesOfSite(client.quotes, site).length]))}
    onOpen={onOpen} onAdd={sites.canWrite ? () => onOpen() : undefined} />;
}

export default ClientDetails;
