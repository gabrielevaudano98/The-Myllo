import '../styles/registry.css';
import { customerDescriptor } from '../domain/customer';
import { money, quoteLabel } from '../domain/quote';
import React, { useRef, useState } from 'react';
import { Client } from '../../types';
import { Plus, Trash2, ChevronRight } from 'lucide-react';
import QuoteTypeModal from '../components/QuoteTypeModal';
import { QuoteType } from '../../types';
import { UnreadableQuoteRow } from '../components/UnreadableQuoteRow';
import SubjectModal from '../components/SubjectModal';

interface ClientDetailsProps {
  client?: Client | null;
  onBack: () => void;
  /** Name of the back destination (#41), e.g. «Clienti», «Home». */
  backLabel?: string;
  onEditClient: () => void;
  onCreateQuote: (type: QuoteType, subject?: string) => void | Promise<void>;
  onOpenQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
}

export const ClientDetails: React.FC<ClientDetailsProps> = ({
  client,
  onBack,
  backLabel = 'Clienti',
  onEditClient,
  onCreateQuote,
  onOpenQuote,
  onDeleteQuote
}) => {
  const [isTypeOpen, setIsTypeOpen] = useState(false);
  const [pendingType, setPendingType] = useState<QuoteType | null>(null);
  const [isSubjectOpen, setIsSubjectOpen] = useState(false);
  const creating = useRef(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  if (!client) return null;

  const handleTypeSelect = (t: QuoteType) => {
    setPendingType(t);
    setCreateError("");
    setIsSubjectOpen(true);
  };

  const handleSubjectConfirm = async (subject: string) => {
    if (!pendingType || creating.current) return;
    creating.current = true;
    setIsCreating(true);
    setCreateError("");
    try {
      await onCreateQuote(pendingType, subject);
      setPendingType(null);
      setIsSubjectOpen(false);
    } catch {
      setCreateError("Non è stato possibile creare il preventivo. Riprova.");
    } finally {
      creating.current = false;
      setIsCreating(false);
    }
  };

  return (
    <div className="registry registry-detail max-w-4xl mx-auto animate-slide-in space-y-4 md:space-y-6 px-2 md:px-0">
      <QuoteTypeModal isOpen={isTypeOpen} onClose={() => setIsTypeOpen(false)} onSelect={(t: QuoteType) => { setIsTypeOpen(false); handleTypeSelect(t); }} />
      <SubjectModal isOpen={isSubjectOpen} initial={''} onCancel={() => { setIsSubjectOpen(false); setPendingType(null); }} onConfirm={handleSubjectConfirm} isBusy={isCreating} error={createError} />

      <button className="quiet" onClick={onBack}>‹ {backLabel}</button>
      <div className="line flex-wrap">
        <h1 className="font-serif text-3xl">{client.info.name}</h1>
        <button className="quiet" id="edit-client-action" onClick={onEditClient}>Modifica contatti</button>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <span data-testid="client-summary">{customerDescriptor(client.info)}</span>
        {client.info.phone && <a className="underline" href={'tel:'+client.info.phone}>{client.info.phone}</a>}
        {client.info.email && <a className="underline break-all" href={'mailto:'+client.info.email}>{client.info.email}</a>}
      </div>
      <div className="line flex-wrap">
        <h2 className="font-semibold">Preventivi ({client.quotes.length})</h2>
        <button className="action" onClick={() => setIsTypeOpen(true)}><Plus size={18}/>Nuovo preventivo</button>
      </div>
      <div>
        {!client.quotes.length && !client.unreadableQuotes?.length && <p className="blank">Crea il primo preventivo per {client.info.name}.</p>}
        {client.quotes.map(q => <div key={q.id} className="entry">
          <button onClick={() => onOpenQuote(q.id)}>
            <span><strong>{q.subject || 'Preventivo ' + quoteLabel(q)}</strong>
              <small>{q.subject && quoteLabel(q) + ' · '}{q.date}</small></span>
            <b>{money(q.totalCost)}</b><ChevronRight size={17}/>
          </button>
          <button className="remove" aria-label={'Elimina preventivo '+quoteLabel(q)} onClick={() => onDeleteQuote(q.id)}><Trash2 size={16}/></button>
        </div>)}
        {(client.unreadableQuotes || []).map(u => <UnreadableQuoteRow key={'u' + u.id} quote={u} />)}
      </div>
    </div>
  );
};
export default ClientDetails;
