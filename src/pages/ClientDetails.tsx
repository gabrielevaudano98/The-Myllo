import '../styles/registry.css';
import React, { useState } from 'react';
import { FilePlus2, FileText, Mail, Pencil, Phone, Plus } from 'lucide-react';
import { Button, EmptyState } from '../../components/ui';
import type { Client, Quote, QuoteType, QuoteTemplate } from '../../types';
import { compareQuotesNewest, money, sumMoney } from '../domain/quote';
import { plural } from '../domain/quoteArchive';
import { QuoteCollection } from '../components/ArchiveRow';
import { NewQuoteDialog } from '../components/NewQuoteDialog';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';
import { BackLink } from '../components/BackLink';
import { useQuoteStatuses } from '../hooks/useQuoteStatuses';

interface ClientDetailsProps {
  client?: Client | null;
  onBack: () => void;
  /** Name of the place "back" returns to (default the client archive). */
  backLabel?: string;
  onEditClient: () => void;
  onCreateQuote: (type: QuoteType, subject?: string, template?: QuoteTemplate) => void | Promise<void>;
  onOpenQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
  onDuplicateQuote?: (quote: Quote) => void;
}

const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

/** Client sheet (#38): actionable contacts, registry data, and the client's quotes with the archive rows. */
export const ClientDetails: React.FC<ClientDetailsProps> = ({ client, onBack, backLabel = 'Clienti', onEditClient, onCreateQuote, onOpenQuote, onDeleteQuote, onDuplicateQuote }) => {
  const [creating, setCreating] = useState(false);
  const statuses = useQuoteStatuses();
  if (!client) return null;
  const { info } = client;
  const phone = info.phone?.trim();
  const email = info.email?.trim();
  const quotes = [...client.quotes].sort(compareQuotesNewest);
  const unreadable = client.unreadableQuotes || [];
  const sum = sumMoney(quotes.map(q => q.totalCost));
  const address = [info.address?.trim(), [info.zip?.trim(), info.city?.trim(), info.province?.trim() ? `(${info.province.trim()})` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const details = [
    { label: 'Indirizzo', value: address },
    { label: 'Partita IVA o codice fiscale', value: info.taxId?.trim() },
  ].filter(item => item.value);
  const empty = !quotes.length && !unreadable.length;

  return (
    <div className="archive client-sheet">
      <BackLink className="client-sheet__back" label={backLabel} onClick={onBack} />

      <h1 className="archive__title client-sheet__name">{info.name}</h1>

      <div className="client-sheet__body">
        <section className="client-sheet__info" aria-labelledby="client-info-title">
          <div className="client-sheet__info-head">
            <h2 id="client-info-title" className="client-sheet__info-title">Contatti</h2>
            <Button id="edit-client-action" className="client-sheet__edit" variant="ghost" iconStart={<Pencil aria-hidden="true" size={18} />} onClick={onEditClient}>Modifica contatti</Button>
          </div>
          {phone || email ? <div className="client-sheet__contacts">
            {phone && <a className="client-sheet__contact" href={telHref(phone)}>
              <Phone aria-hidden="true" size={20} />
              <span className="client-sheet__contact-text"><span className="client-sheet__contact-label">Chiama</span>{' '}<span className="client-sheet__value">{phone}</span></span></a>}
            {email && <a className="client-sheet__contact" href={'mailto:' + email}>
              <Mail aria-hidden="true" size={20} />
              <span className="client-sheet__contact-text"><span className="client-sheet__contact-label">Scrivi a</span>{' '}<span className="client-sheet__value" title={email}>{email}</span></span></a>}
          </div> : <p className="client-sheet__none">Nessun telefono o email. Aggiungili per chiamare il cliente e inviargli i preventivi.</p>}
          {details.length > 0 && <dl className="client-sheet__details">
            {details.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
          </dl>}
        </section>

        <section className="client-sheet__quotes" aria-labelledby="client-quotes-title">
          <div className="client-sheet__section-head">
            <div>
              <h2 id="client-quotes-title" className="client-sheet__h2">Preventivi</h2>
              {quotes.length > 0 && <p className="archive__count">{plural(quotes.length, 'preventivo', 'preventivi')} · <span className="tabular">{money(sum)}</span> in totale</p>}
            </div>
            {!empty && <Button iconStart={<Plus aria-hidden="true" size={20} />} onClick={() => setCreating(true)}>Nuovo preventivo</Button>}
          </div>
          {empty ? (
            <EmptyState headingLevel={3} icon={<FileText size={28} />} title={`Nessun preventivo per ${info.name}`}
              description="Scegli il tipo di lavoro e compila misure e voci nell’editor. Il preventivo resta salvato anche senza rete."
              action={<Button iconStart={<FilePlus2 aria-hidden="true" size={18} />} onClick={() => setCreating(true)}>Crea preventivo</Button>} />
          ) : <>
            {quotes.length > 0 && <QuoteCollection label={'Preventivi di ' + info.name}
              entries={quotes.map(quote => ({ quote, clientId: info.id, clientName: info.name }))} statuses={statuses}
              onOpen={entry => onOpenQuote(entry.quote.id)} onDelete={entry => onDeleteQuote(entry.quote.id)}
              onDuplicate={onDuplicateQuote ? entry => onDuplicateQuote(entry.quote) : undefined} />}
            {unreadable.length > 0 && <div className="client-sheet__unreadable">{unreadable.map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}</div>}
          </>}
        </section>
      </div>

      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} fixedClient={{ id: info.id, name: info.name }}
        onCreate={async (_target, type, subject, template) => { await onCreateQuote(type, subject, template); setCreating(false); }} />
    </div>
  );
};
export default ClientDetails;
