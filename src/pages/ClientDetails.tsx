import '../styles/registry.css';
import '../styles/clients.css';
import React, { useCallback, useState } from 'react';
import { BellPlus, Check, CheckCheck, ChevronRight, FilePlus2, FileText, Mail, MapPin, MessageCircle, Pencil, Phone, Plus, Send, Trash2 } from 'lucide-react';
import { Button, buttonClass, EmptyState, Menu, type MenuItem } from '../../components/ui';
import type { Cantiere, Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { compareQuotesNewest, money } from '../domain/quote';
import { clientSituation, situationText } from '../domain/clientPipeline';
import { BASIS_LABELS, commercialQuotes, sumByBasis, type Amount } from '../domain/commercialStats';
import { canTransition } from '../domain/quoteLifecycle';
import { QuoteCollection, quoteTitle, useMediaQuery, type QuoteEntry } from '../components/ArchiveRow';
import { FollowUpDialog, OutcomeDialog, type CommercialTarget } from '../components/CommercialDialogs';
import { NewQuoteDialog } from '../components/NewQuoteDialog';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';
import { BackLink } from '../components/BackLink';
import { CantiereList } from '../components/CantiereList';
import { ClientNotes } from '../components/ClientNotes';
import { NoteTasks } from '../components/notes/NoteTasks';
import { useNotes, useNotesAbout, type ClientNotesSource } from '../hooks/useClientNotes';
import { useNotesPage } from '../hooks/useNotesPage';
import { useTeam, type TeamMember } from '../hooks/useTeam';
import { useWorkSites } from '../hooks/useWorkSites';
import { notePlace, reachableNotes } from '../domain/clientNotes';
import { quotesOfSite } from '../domain/workSites';
import { mapsPlatform, mapsUrl } from '../domain/workSite';
import { useCommercialActions, type CommercialOverrides } from '../hooks/useCommercialActions';
import { whatsappUrl } from '../services/shareLinks';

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
  /** A cantiere of this client, or the list where one is added. Absent: no «Cantieri» section. */
  onOpenSites?: (site?: Cantiere) => void;
  /** A cantiere by id, for a task written there. */
  onOpenSite?: (siteId: string) => void;
  /** Notes given by a preview; absent = the ones of the account. */
  notes?: ClientNotesSource;
  /** People given by a preview; absent = the ones of the impresa. */
  team?: readonly TeamMember[];
}

const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

const sumText = (amounts: Amount[] | null) => (amounts ?? []).map(a => `${money(a.cents / 100)} ${BASIS_LABELS[a.basis]}`).join(' + ');

/** The brush strokes of the brand mark, as on the home. */
const Strokes = () => <span className="client-hero__art" aria-hidden="true">
  <svg viewBox="0 0 150 120" preserveAspectRatio="xMaxYMid slice" focusable="false">
    <path d="M12 120 58 0" strokeWidth="24" /><path d="M58 120 92 32" strokeWidth="13" /><path className="client-hero__accent" d="M92 120 138 0" strokeWidth="24" />
  </svg>
</span>;

/** Client sheet (#38): who and how to reach them, the one next step, the quotes, then the registry data. */
export const ClientDetails: React.FC<ClientDetailsProps> = ({ client, onBack, backLabel = 'Clienti', onEditClient, onCreateQuote, onOpenQuote, onDeleteQuote, onDeleteClient, onDuplicateQuote, onOpenSites, onOpenSite, notes, team: givenTeam, commercial, onFollowUp, onOutcome }) => {
  const [creating, setCreating] = useState(false);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const { data, statuses, remind, mark, canRemind, canAssign } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  const allNotes = useNotes(notes);
  const subject = { clientId: client?.info.id ?? '' };
  const source = useNotesAbout(allNotes, subject);
  const page = useNotesPage(subject, source);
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
  const details: { label: string; value?: string; maps?: string | null }[] = [
    { label: 'Telefono', value: phone },
    { label: 'Email', value: email },
    { label: 'Indirizzo', value: address, maps },
    { label: 'Partita IVA o codice fiscale', value: info.taxId?.trim() },
  ].filter(item => item.value);
  const empty = !quotes.length && !unreadable.length;

  const situation = clientSituation(client, data);
  const current = situation?.quote ?? null;
  const step = situation && current && (situation.state === 'draft' || situation.state === 'waiting' || situation.state === 'call') ? situation.state : null;
  const targetOf = (quote: Quote): CommercialTarget => ({ quoteId: quote.id, clientName: info.name, title: quoteTitle(quote) });
  // Accepted and awaiting apart, and never one figure across different VAT bases.
  const sent = data ? commercialQuotes([client], data.records).filter(q => !q.record.archivedAt) : [];
  const totals = ([['Accettati', 'accepted'], ['In attesa', 'sent']] as const).map(([label, status]) => {
    const own = sent.filter(q => q.record.status === status);
    return { label, count: own.length, value: sumText(sumByBasis(own)) };
  }).filter(total => total.value);
  // With a next step the situation is said there, once.
  const about = [info.city?.trim(), situation && !step && situation.state !== 'none' ? situationText(situation) : ''].filter(Boolean);
  const clientItems: MenuItem[] = onDeleteClient ? [
    { id: 'edit', label: 'Modifica contatti', icon: <Pencil size={18} />, onSelect: onEditClient },
    { id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger', separated: true, onSelect: onDeleteClient },
  ] : [];
  // A sum of one quote only repeats the row below it.
  const summed = totals.length > 0 && totals.some(total => total.count > 1);
  const next = situation ? situationText(situation) : '';
  const caller = current ? data?.records.get(current.id)?.followUpAssignee : null;
  const waitingOnly = step === 'waiting' && next.startsWith('Inviato');
  const extraItems = (entry: QuoteEntry): MenuItem[] => {
    const view = statuses?.get(entry.quote.id);
    if (!view || !canTransition(view.status, 'accepted')) return [];
    return [
      { id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => setOutcomeFor(targetOf(entry.quote)) },
      ...(canRemind ? [{ id: 'remind', label: 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => setRemindFor(targetOf(entry.quote)) }] : []),
    ];
  };

  // Beside the page where there is room, otherwise before the quotes: never at the bottom.
  const tasks = <NoteTasks key={info.id} page={page} source={source} team={team} nameOf={nameOf} elsewhere={{
    tasks: reachableNotes(allNotes.notes, [client]).filter(note => (note.quoteId || note.siteId) && note.kind === 'task'),
    placeOf: note => notePlace(note, client.quotes) ?? '',
    onOpen: note => { if (note.quoteId) onOpenQuote(note.quoteId); else if (note.siteId) onOpenSite?.(note.siteId); },
  }} />;

  return (
    <div className="archive client-sheet">
      <BackLink className="client-sheet__back" label={backLabel} onClick={onBack} />

      <header className="client-hero">
        <Strokes />
        <div className="client-hero__who">
          <h1 className="archive__title client-sheet__name" title={info.name} data-long={info.name.length > 40 || undefined}>{info.name}</h1>
          {about.length > 0 && <p className="client-hero__about spaced">{about.map(text => <span key={text}>{text}</span>)}</p>}
        </div>
        {clientItems.length > 0 && <Menu className="client-hero__menu" label={'Altre azioni per ' + info.name} items={clientItems} />}
        <div className="client-sheet__actions">
          {phone ? <>
            <a className={buttonClass('outline', 'lg')} href={telHref(phone)}><Phone aria-hidden="true" size={20} />Chiama</a>
            <a className={buttonClass('outline', 'lg')} href={whatsappUrl(phone, '')} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" size={20} />WhatsApp</a>
          </> : <Button variant="outline" size="lg" iconStart={<Phone aria-hidden="true" size={20} />} onClick={onEditClient}>Aggiungi telefono</Button>}
          {email && <a className={buttonClass('outline', 'lg')} href={'mailto:' + email}><Mail aria-hidden="true" size={20} />Email</a>}
        </div>
      </header>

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
            {summed && <p className="archive__count">{totals.map(total => <span key={total.label} className="client-sheet__total">{total.label}: <span className="tabular">{total.value}</span></span>)}</p>}
            {empty ? (
              <EmptyState headingLevel={3} icon={<FileText size={28} />} title={`Nessun preventivo per ${info.name}`}
                description="Scegli il tipo di lavoro e inserisci misure e lavorazioni. Il preventivo resta salvato anche senza rete."
                action={<Button iconStart={<FilePlus2 aria-hidden="true" size={18} />} onClick={() => setCreating(true)}>Crea preventivo</Button>} />
            ) : <>
              {quotes.length > 0 && <QuoteCollection label={'Preventivi di ' + info.name} showDraft compact extraItems={extraItems}
                entries={quotes.map(quote => ({ quote, clientId: info.id, clientName: info.name }))} statuses={statuses}
                onOpen={entry => onOpenQuote(entry.quote.id)} onDelete={entry => onDeleteQuote(entry.quote.id)}
                onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.quote) : undefined} />}
              {unreadable.length > 0 && <div className="client-sheet__unreadable">{unreadable.map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}</div>}
            </>}
          </section>

          <ClientNotes key={'notes' + info.id} page={page} source={source} team={team} nameOf={nameOf} />

          {onOpenSites && <ClientSites client={client} onOpen={onOpenSites} />}
        </div>

        <div className="client-sheet__side">
        {wide && tasks}
        <section className="client-card client-sheet__info" aria-labelledby="client-info-title">
          <div className="client-sheet__info-head">
            <h2 id="client-info-title" className="client-sheet__info-title">Dati del cliente</h2>
            <Button id="edit-client-action" className="client-sheet__edit" variant="ghost" iconStart={<Pencil aria-hidden="true" size={18} />} onClick={onEditClient}>Modifica contatti</Button>
          </div>
          {details.length > 0 ? <dl className="client-sheet__details">
            {details.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}{item.maps && <a className="client-sheet__maps" href={item.maps}
              {...(platform === 'android' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}><MapPin aria-hidden="true" size={18} />Apri in Mappe</a>}</dd></div>)}
          </dl> : <p className="client-sheet__none">Nessun telefono o email. Aggiungili per chiamare il cliente e inviargli i preventivi.</p>}
        </section>
        </div>
      </div>

      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} />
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
