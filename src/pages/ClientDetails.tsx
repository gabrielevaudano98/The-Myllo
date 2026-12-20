import '../styles/registry.css';
import React, { useState } from 'react';
import { ChevronLeft, FilePlus2, FileText, Mail, Pencil, Phone, Plus } from 'lucide-react';
import { Button, EmptyState, buttonClass } from '../../components/ui';
import type { Client, QuoteType } from '../../types';
import { customerDescriptor } from '../domain/customer';
import { compareQuotesNewest, money } from '../domain/quote';
import { plural } from '../domain/quoteArchive';
import { QuoteCollection } from '../components/ArchiveRow';
import { NewQuoteDialog } from '../components/NewQuoteDialog';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';

interface ClientDetailsProps {
  client?: Client | null;
  onBack: () => void;
  /** Name of the place "back" returns to (default the client archive). */
  backLabel?: string;
  onEditClient: () => void;
  onCreateQuote: (type: QuoteType, subject?: string) => void | Promise<void>;
  onOpenQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
}

const telHref = (phone: string) => 'tel:' + phone.replace(/[^\d+]/g, '');

/** Client sheet (#38): actionable contacts, registry data, and the client's quotes with the archive rows. */
export const ClientDetails: React.FC<ClientDetailsProps> = ({ client, onBack, backLabel = 'Clienti', onEditClient, onCreateQuote, onOpenQuote, onDeleteQuote }) => {
  const [creating, setCreating] = useState(false);
  if (!client) return null;
  const { info } = client;
  const quotes = [...client.quotes].sort(compareQuotesNewest);
  const unreadable = client.unreadableQuotes || [];
  const sum = quotes.reduce((n, q) => n + Math.round((Number.isFinite(q.totalCost) ? q.totalCost : 0) * 100), 0) / 100;
  const address = [info.address?.trim(), [info.zip?.trim(), info.city?.trim(), info.province?.trim() ? `(${info.province.trim()})` : ''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const details = [
    { label: 'Indirizzo', value: address },
    { label: 'Partita IVA o codice fiscale', value: info.taxId?.trim() },
  ].filter(item => item.value);
  const empty = !quotes.length && !unreadable.length;

  return (
    <div className="archive client-sheet">
      <button type="button" className="archive__back" onClick={onBack}><ChevronLeft aria-hidden="true" size={20} />{backLabel}</button>

      <header className="client-sheet__head">
        <h1 className="archive__title client-sheet__name">{info.name}</h1>
        <p className="client-sheet__summary" data-testid="client-summary">{customerDescriptor(info)}</p>
      </header>

      <div className="client-sheet__contacts">
        {info.phone?.trim() && <a className={buttonClass('outline', 'md', false, 'client-sheet__contact')} href={telHref(info.phone)}>
          <Phone aria-hidden="true" size={18} /><span>Chiama <span className="client-sheet__value">{info.phone}</span></span></a>}
        {info.email?.trim() && <a className={buttonClass('outline', 'md', false, 'client-sheet__contact')} href={'mailto:' + info.email.trim()}>
          <Mail aria-hidden="true" size={18} /><span>Scrivi a <span className="client-sheet__value">{info.email}</span></span></a>}
        <Button id="edit-client-action" variant="ghost" iconStart={<Pencil aria-hidden="true" size={18} />} onClick={onEditClient}>Modifica contatti</Button>
      </div>

      {details.length > 0 && <dl className="client-sheet__details">
        {details.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
      </dl>}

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
            entries={quotes.map(quote => ({ quote, clientId: info.id, clientName: info.name }))}
            onOpen={entry => onOpenQuote(entry.quote.id)} onDelete={entry => onDeleteQuote(entry.quote.id)} />}
          {unreadable.length > 0 && <div className="client-sheet__unreadable">{unreadable.map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}</div>}
        </>}
      </section>

      <NewQuoteDialog open={creating} onClose={() => setCreating(false)} fixedClient={{ id: info.id, name: info.name }}
        onCreate={async (_target, type, subject) => { await onCreateQuote(type, subject); setCreating(false); }} />
    </div>
  );
};
export default ClientDetails;
