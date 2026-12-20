import type { Quote } from '../../types';
import { quoteLabel } from './quote.ts';

/** Confirmation text for deleting a quote, using the same number shown in lists. */
export function deleteQuoteConfirmation(quote: Quote, clientName: string) {
  const draft = !quote.quoteNumber;
  const parts = [
    `Preventivo ${quoteLabel(quote)}${draft ? ' (Bozza senza numero)' : ''}`,
    quote.subject ? `Oggetto: ${quote.subject}` : '',
    `Cliente: ${clientName}`,
  ].filter(Boolean);
  return {
    title: 'Elimina Preventivo',
    message: `${parts.join(' · ')}. L’eliminazione non si può annullare.`,
    confirmLabel: 'Elimina definitivamente',
  };
}
