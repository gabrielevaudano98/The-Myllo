import type { Client, Quote } from '../../types';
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
    message: `${parts.join(' · ')}. Per qualche secondo potrai annullare.`,
    confirmLabel: 'Elimina definitivamente',
  };
}

const LISTED_QUOTES = 5;

/**
 * Confirmation for deleting a customer (#50): names the object, lists the
 * documents that go with it and offers the one alternative that exists (review
 * them first). There is no customer archive: deletion is final once the undo
 * window ends, and the text says so.
 */
export function deleteClientConfirmation(client: Client) {
  const quotes = client.quotes;
  const labels = quotes.map(q => {
    const base = `${quoteLabel(q)}${q.quoteNumber ? '' : ' (bozza)'}`;
    return q.subject ? `${base} · ${q.subject}` : base;
  });
  const shown = labels.slice(0, LISTED_QUOTES);
  if (labels.length > LISTED_QUOTES) shown.push(`e altri ${labels.length - LISTED_QUOTES}`);
  const impact = quotes.length
    ? `Verranno eliminati anche ${quotes.length === 1 ? 'il suo preventivo' : `i suoi ${quotes.length} preventivi`}.`
    : 'Il cliente non ha preventivi.';
  return {
    title: `Eliminare “${client.info.name}”?`,
    message: `${impact} Per qualche secondo potrai annullare; poi l’eliminazione sarà definitiva.`,
    details: shown,
    confirmLabel: 'Elimina cliente',
    alternativeLabel: quotes.length ? 'Rivedi i preventivi' : undefined,
  };
}

/** Toast copy shown during the undo window. */
export const deletedClientNotice = (name: string) => `Cliente “${name}” eliminato`;
export const deletedQuoteNotice = (label: string) => `Preventivo ${label} eliminato`;
