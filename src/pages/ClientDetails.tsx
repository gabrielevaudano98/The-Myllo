import '../styles/registry.css';
import React, { useState } from 'react';
import { BellPlus, CheckCheck, FilePlus2, FileText, Mail, MessageCircle, Pencil, Phone, Plus, Send } from 'lucide-react';
import { Button, buttonClass, EmptyState, type MenuItem } from '../../components/ui';
import type { Cantiere, Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { compareQuotesNewest, money } from '../domain/quote';
import { clientSituation, STATE_LABELS } from '../domain/clientPipeline';
import { BASIS_LABELS, commercialQuotes, sumByBasis, type Amount } from '../domain/commercialStats';
import { canTransition } from '../domain/quoteLifecycle';
import { plural } from '../domain/quoteArchive';
import { QuoteCollection, quoteTitle, type QuoteEntry } from '../components/ArchiveRow';
import { FollowUpDialog, OutcomeDialog, type CommercialTarget } from '../components/CommercialDialogs';
import { NewQuoteDialog } from '../components/NewQuoteDialog';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';
import { BackLink } from '../components/BackLink';
import { CantiereList } from '../components/CantiereList';
import { useWorkSites } from '../hooks/useWorkSites';
import { quotesOfSite } from '../domain/workSites';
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
  onDuplicateQuote?: (quote: Quote) => void;
  /** A cantiere of this client, or the list where one is added. Absent: no «Cantieri» section. */
  onOpenSites?: (site?: Cantiere) => void;
}

const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

const sumText = (amounts: Amount[] | null) => (amounts ?? []).map(a => `${money(a.cents / 100)} ${BASIS_LABELS[a.basis]}`).join(' + ');

/** Client sheet (#38): who, how to reach them, the one next step, the quotes, then the registry data. */
export const ClientDetails: React.FC<ClientDetailsProps> = ({ client, onBack, backLabel = 'Clienti', onEditClient, onCreateQuote, onOpenQuote, onDeleteQuote, onDuplicateQuote, onOpenSites, commercial, onFollowUp, onOutcome }) => {
  const [creating, setCreating] = useState(false);
  const [outcomeFor, setOutcomeFor] = useState<CommercialTarget | null>(null);
  const [remindFor, setRemindFor] = useState<CommercialTarget | null>(null);
  const { data, statuses, remind, mark, canRemind } = useCommercialActions({ commercial, onFollowUp, onOutcome });
  if (!client) return null;
  const { info } = client;
  const phone = info.phone?.trim();
  const email = info.email?.trim();
  const quotes = [...client.quotes].sort(compareQuotesNewest);
  const unreadable = client.unreadableQuotes || [];
  const address = [info.address?.trim(), [info.zip?.trim(), info.city?.trim(), info.province?.trim() ? `(${info.province.trim()})` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const details = [
    { label: 'Telefono', value: phone },
    { label: 'Email', value: email },
    { label: 'Indirizzo', value: address },
    { label: 'Partita IVA o codice fiscale', value: info.taxId?.trim() },
  ].filter(item => item.value);
  const empty = !quotes.length && !unreadable.length;

  const situation = clientSituation(client, data);
  const current = situation?.quote ?? null;
  const step = situation && current && (situation.state === 'draft' || situation.state === 'waiting' || situation.state === 'call') ? situation.state : null;
  const targetOf = (quote: Quote): CommercialTarget => ({ quoteId: quote.id, clientName: info.name, title: quoteTitle(quote) });
  // Accepted and awaiting apart, and never one figure across different VAT bases.
  const sent = data ? commercialQuotes([client], data.records).filter(q => !q.record.archivedAt) : [];
  const totals = [
    { label: 'Accettati', value: sumText(sumByBasis(sent.filter(q => q.record.status === 'accepted'))) },
    { label: 'In attesa', value: sumText(sumByBasis(sent.filter(q => q.record.status === 'sent'))) },
  ].filter(total => total.value);
  const extraItems = (entry: QuoteEntry): MenuItem[] => {
    const view = statuses?.get(entry.quote.id);
    if (!view || !canTransition(view.status, 'accepted')) return [];
    return [
      { id: 'outcome', label: 'Segna l’esito', icon: <CheckCheck size={18} />, onSelect: () => setOutcomeFor(targetOf(entry.quote)) },
      ...(canRemind ? [{ id: 'remind', label: 'Ricordami di richiamare', icon: <BellPlus size={18} />, onSelect: () => setRemindFor(targetOf(entry.quote)) }] : []),
    ];
  };

  return (
    <div className="archive client-sheet">
      <BackLink className="client-sheet__back" label={backLabel} onClick={onBack} />

      <h1 className="archive__title client-sheet__name">{info.name}</h1>
      {situation && <p className="client-state client-sheet__state">
        <span className="client-state__label" data-state={situation.state}>{STATE_LABELS[situation.state]}</span>
        {situation.next && <>{' '}<span>{situation.next}</span></>}
      </p>}

      <div className="client-sheet__actions">
        {phone ? <>
          <a className={buttonClass('outline', 'lg')} href={telHref(phone)}><Phone aria-hidden="true" size={20} />Chiama</a>
          <a className={buttonClass('outline', 'lg')} href={whatsappUrl(phone, '')} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" size={20} />WhatsApp</a>
        </> : <Button variant="outline" size="lg" iconStart={<Phone aria-hidden="true" size={20} />} onClick={onEditClient}>Aggiungi telefono</Button>}
        {email && <a className={buttonClass('outline', 'lg')} href={'mailto:' + email}><Mail aria-hidden="true" size={20} />Email</a>}
      </div>

      <div className="client-sheet__body">
        <div className="client-sheet__main">
          {step && current && <section className="client-sheet__next" aria-labelledby="client-next-title">
            <h2 id="client-next-title" className="client-sheet__info-title">Prossimo passo</h2>
            <p className="client-sheet__next-quote">{quoteTitle(current)}{situation!.amount?.cents ? <> · <span className="tabular">{money(situation!.amount.cents / 100)}</span> {BASIS_LABELS[situation!.amount.basis]}</> : null}</p>
            <div className="client-sheet__next-actions">
              {step === 'draft' && <Button size="lg" iconStart={<Send aria-hidden="true" size={20} />} onClick={() => onOpenQuote(current.id)}>Completa e invia</Button>}
              {step === 'waiting' && <>
                <Button size="lg" iconStart={<CheckCheck aria-hidden="true" size={20} />} onClick={() => setOutcomeFor(targetOf(current))}>Segna l’esito</Button>
                {canRemind && <Button size="lg" variant="outline" iconStart={<BellPlus aria-hidden="true" size={20} />} onClick={() => setRemindFor(targetOf(current))}>Ricordami di richiamare</Button>}
              </>}
              {step === 'call' && <>
                {/* Without a number «Aggiungi telefono» is already above: here the outcome is the step. */}
                {phone ? <a className={buttonClass('primary', 'lg')} href={telHref(phone)}><Phone aria-hidden="true" size={20} />Chiama</a>
                  : <Button size="lg" iconStart={<CheckCheck aria-hidden="true" size={20} />} onClick={() => setOutcomeFor(targetOf(current))}>Segna l’esito</Button>}
                {canRemind && <>
                  <Button size="lg" variant="outline" onClick={() => remind(current.id, null)}>Fatto</Button>
                  <Button size="lg" variant="outline" onClick={() => setRemindFor(targetOf(current))}>Rimanda</Button>
                </>}
              </>}
            </div>
          </section>}

          <section className="client-sheet__quotes" aria-labelledby="client-quotes-title">
            <div className="client-sheet__section-head">
              <div>
                <h2 id="client-quotes-title" className="client-sheet__h2">Preventivi</h2>
                {totals.length > 0 ? <p className="archive__count">{totals.map(total => <span key={total.label} className="client-sheet__total">{total.label}: <span className="tabular">{total.value}</span></span>)}</p>
                  : quotes.length > 0 && <p className="archive__count">{plural(quotes.length, 'preventivo', 'preventivi')}</p>}
              </div>
              {!empty && <Button variant={step ? 'outline' : 'primary'} iconStart={<Plus aria-hidden="true" size={20} />} onClick={() => setCreating(true)}>Nuovo preventivo</Button>}
            </div>
            {empty ? (
              <EmptyState headingLevel={3} icon={<FileText size={28} />} title={`Nessun preventivo per ${info.name}`}
                description="Scegli il tipo di lavoro e inserisci misure e lavorazioni. Il preventivo resta salvato anche senza rete."
                action={<Button iconStart={<FilePlus2 aria-hidden="true" size={18} />} onClick={() => setCreating(true)}>Crea preventivo</Button>} />
            ) : <>
              {quotes.length > 0 && <QuoteCollection label={'Preventivi di ' + info.name} showDraft extraItems={extraItems}
                entries={quotes.map(quote => ({ quote, clientId: info.id, clientName: info.name }))} statuses={statuses}
                onOpen={entry => onOpenQuote(entry.quote.id)} onDelete={entry => onDeleteQuote(entry.quote.id)}
                onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.quote) : undefined} />}
              {unreadable.length > 0 && <div className="client-sheet__unreadable">{unreadable.map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}</div>}
            </>}
          </section>

          {onOpenSites && <ClientSites client={client} onOpen={onOpenSites} />}
        </div>

        <section className="client-sheet__info" aria-labelledby="client-info-title">
          <div className="client-sheet__info-head">
            <h2 id="client-info-title" className="client-sheet__info-title">Dati del cliente</h2>
            <Button id="edit-client-action" className="client-sheet__edit" variant="ghost" iconStart={<Pencil aria-hidden="true" size={18} />} onClick={onEditClient}>Modifica contatti</Button>
          </div>
          {details.length > 0 ? <dl className="client-sheet__details">
            {details.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
          </dl> : <p className="client-sheet__none">Nessun telefono o email. Aggiungili per chiamare il cliente e inviargli i preventivi.</p>}
        </section>
      </div>

      <OutcomeDialog target={outcomeFor} onClose={() => setOutcomeFor(null)} onConfirm={mark} />
      <FollowUpDialog target={remindFor} onClose={() => setRemindFor(null)}
        // Moving an existing reminder counts as «Rimanda».
        onPick={(quoteId, on) => remind(quoteId, on, !!data?.records.get(quoteId)?.followUpOn)} />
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
