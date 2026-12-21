import type { Quote } from '../../types';
import { quoteLabel } from './quote.ts';

// Recoverable trash, "Eliminati" (#50). Pure helpers shared by the trash view,
// the confirmations and the repository (retention of the server purge).

/** Days an item stays in "Eliminati" before it is deleted permanently. */
export const TRASH_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

/** Whole days left before permanent deletion (0 = expires today or already expired). */
export function trashDaysLeft(deletedAt: string, now: number = Date.now()): number {
  const at = Date.parse(deletedAt);
  if (!Number.isFinite(at)) return TRASH_RETENTION_DAYS;
  return Math.max(0, Math.ceil((at + TRASH_RETENTION_DAYS * DAY_MS - now) / DAY_MS));
}

export function trashExpiryLabel(deletedAt: string, now: number = Date.now()): string {
  const days = trashDaysLeft(deletedAt, now);
  if (days === 0) return 'Eliminazione definitiva entro oggi';
  return days === 1 ? 'Resta 1 giorno' : `Restano ${days} giorni`;
}

const quoteLine = (quote: Quote) => {
  const base = `Preventivo ${quoteLabel(quote)}${quote.quoteNumber ? '' : ' (bozza)'}`;
  return quote.subject ? `${base} · ${quote.subject}` : base;
};
const LISTED = 5;
const listed = (lines: string[]) => lines.length > LISTED ? [...lines.slice(0, LISTED), `e altri ${lines.length - LISTED}`] : lines;

/** Confirmation for the permanent deletion of a customer from the trash: object, impact, no undo. */
export function purgeClientConfirmation(name: string, quotes: Quote[]) {
  return {
    title: `Eliminare definitivamente “${name}”?`,
    message: `${quotes.length ? `Verranno eliminati per sempre anche ${quotes.length === 1 ? 'il suo preventivo' : `i suoi ${quotes.length} preventivi`}.` : 'Il cliente non ha preventivi.'} Non si potrà annullare né ripristinare.`,
    details: listed(quotes.map(quoteLine)),
    confirmLabel: 'Elimina definitivamente',
  };
}

export function purgeQuoteConfirmation(quote: Quote, clientName: string) {
  return {
    title: 'Eliminare definitivamente il preventivo?',
    message: `${quoteLine(quote)} · Cliente: ${clientName || 'sconosciuto'}. Non si potrà annullare né ripristinare.`,
    confirmLabel: 'Elimina definitivamente',
  };
}

export function emptyTrashConfirmation(clients: number, quotes: number) {
  const parts = [
    clients ? (clients === 1 ? '1 cliente con i suoi preventivi' : `${clients} clienti con i loro preventivi`) : '',
    quotes ? (quotes === 1 ? '1 preventivo' : `${quotes} preventivi`) : '',
  ].filter(Boolean);
  return {
    title: 'Svuotare gli Eliminati?',
    message: `Verranno eliminati per sempre ${parts.join(' e ')}. Non si potrà annullare né ripristinare.`,
    confirmLabel: 'Svuota definitivamente',
  };
}
