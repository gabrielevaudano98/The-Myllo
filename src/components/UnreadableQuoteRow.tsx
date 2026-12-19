import React from 'react';
import toast from 'react-hot-toast';
import type { UnreadableQuote } from '../../types';

/** Read-only row for a stored quote this app version cannot open: no edit/delete, only recovery copy. */
export const UnreadableQuoteRow: React.FC<{ quote: UnreadableQuote }> = ({ quote }) => {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(quote.raw, null, 2));
      toast.success('Dati copiati');
    } catch {
      toast.error('Copia non riuscita. Riprova.');
    }
  };
  return <div className="entry" role="group" aria-disabled="true" aria-label={'Preventivo non leggibile ' + (quote.quoteNumber || quote.id.slice(0, 6))}>
    <span className="flex-1 opacity-80">
      <strong>Preventivo {quote.quoteNumber || '#' + quote.id.slice(0, 6).toUpperCase()}</strong>
      <small className="block">{quote.detail}</small>
      <small className="block">Documento non leggibile da questa versione: aggiorna l’app</small>
    </span>
    <button type="button" className="quiet" onClick={() => void copy()}>Copia dati</button>
  </div>;
};
