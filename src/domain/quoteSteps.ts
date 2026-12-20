import { QuoteType, type Quote } from '../../types.ts';
import { roomRows } from './roomLines.ts';
import { workLine } from './quote.ts';

/**
 * Quote editor path (#44): the same four steps for every quote type.
 * Pure rules only (labels, per-step validation, resume); amounts come from domain/quote.
 */
export type QuoteStep = 1 | 2 | 3 | 4;
export const QUOTE_STEPS: readonly QuoteStep[] = [1, 2, 3, 4];

export interface StepCopy {
  /** Short stepper label (fits four columns at 320px). */
  label: string;
  /** Step heading inside the editor. */
  title: string;
  /** One sentence under the heading: what to do here. */
  description: string;
  /** Verb-first name of the button that leads here from the previous step. */
  enter: string;
}

export function stepCopy(step: QuoteStep, type: QuoteType): StepCopy {
  switch (step) {
    case 1: return { label: 'Dati', title: 'Cliente e oggetto', enter: 'Torna ai dati',
      description: 'Controlla a chi è intestato il preventivo e scrivi in poche parole di che lavoro si tratta.' };
    case 2: return type === QuoteType.INTERNI
      ? { label: 'Lavori', title: 'Ambienti e misure', enter: 'Prosegui ai lavori',
        description: 'Aggiungi un ambiente alla volta: misure e lavorazioni calcolano il totale da sole.' }
      : { label: 'Lavori', title: type === QuoteType.ESTERNI ? 'Facciata e lavorazioni' : 'Voci di lavoro', enter: 'Prosegui ai lavori',
        description: 'Ogni voce ha quantità e prezzo: il totale si aggiorna mentre scrivi.' };
    case 3: return { label: 'Condizioni', title: 'Moduli e note', enter: 'Prosegui alle condizioni',
      description: 'Aggiungi i testi riutilizzabili (garanzia, pagamenti, tempi) e le note finali del PDF.' };
    case 4: return { label: 'Riepilogo', title: 'Riepilogo', enter: 'Prosegui al riepilogo',
      description: 'Controlla i dati, poi crea il PDF: dall’anteprima puoi scaricarlo, condividerlo o inviarlo.' };
  }
}

export interface StepInput {
  subject?: string;
  /** Discount error from domain validation (or unparsable field text). */
  discountError?: string | null;
}

export interface StepIssue {
  step: QuoteStep;
  /** DOM id of the field to focus. */
  field: string;
  message: string;
}

export const SUBJECT_REQUIRED = 'Scrivi l’oggetto del preventivo, ad esempio «Tinteggiatura appartamento».';

/** What blocks leaving a step forward. Steps 3 and 4 are always complete (modules and notes are optional). */
export function stepIssue(step: QuoteStep, input: StepInput): StepIssue | null {
  if (step === 1 && !(input.subject ?? '').trim()) return { step, field: 'quote-subject', message: SUBJECT_REQUIRED };
  if (step === 2 && input.discountError) return { step, field: 'quote-discount', message: input.discountError };
  return null;
}

/**
 * Moving forward validates every step that is skipped or left; moving back never does.
 * Returns the first blocking issue, or null when `to` can be shown.
 */
export function blockingIssue(from: QuoteStep, to: QuoteStep, input: StepInput): StepIssue | null {
  for (let step = from; step < to; step++) {
    const issue = stepIssue(step as QuoteStep, input);
    if (issue) return issue;
  }
  return null;
}

export const nextStep = (step: QuoteStep): QuoteStep | null => (step < 4 ? (step + 1) as QuoteStep : null);
export const previousStep = (step: QuoteStep): QuoteStep | null => (step > 1 ? (step - 1) as QuoteStep : null);

/** Device-only UI state: the last step per document, never document data. */
export const stepStorageKey = (quoteId: string) => `myllo:quote-step:${quoteId}`;
export function parseStoredStep(raw: string | null | undefined): QuoteStep {
  const value = Number(raw);
  return value === 2 || value === 3 || value === 4 ? value : 1;
}

/**
 * Step to reopen a document on: the stored one, unless an earlier step now blocks it
 * (e.g. the subject was cleared elsewhere), so resuming never skips validation.
 */
export function resumeStep(stored: QuoteStep, input: StepInput): QuoteStep {
  return blockingIssue(1, stored, input)?.step ?? stored;
}

export interface StepProgress { done: boolean; summary: string }

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Whether each step already holds what it asks for, with a short summary for the stepper and the review. */
export function stepProgress(quote: Quote): Record<QuoteStep, StepProgress> {
  const subject = (quote.subject ?? '').trim();
  const isRooms = quote.type === QuoteType.INTERNI;
  const rooms = quote.rooms ?? [];
  const items = quote.workItems ?? [];
  const incomplete = isRooms ? rooms.some(room => roomRows(room).issues.length > 0) : false;
  const workCount = isRooms ? rooms.length : items.length;
  const modules = (quote.customModules ?? []).length;
  const notes = Boolean((quote.notes ?? '').trim());
  return {
    1: { done: Boolean(subject), summary: subject || 'Oggetto da scrivere' },
    2: { done: workCount > 0 && !incomplete,
      summary: workCount === 0 ? (isRooms ? 'Nessun ambiente' : 'Nessuna voce')
        : isRooms ? plural(workCount, 'ambiente', 'ambienti') : plural(workCount, 'voce', 'voci') },
    3: { done: modules > 0 || notes,
      summary: [modules ? plural(modules, 'modulo', 'moduli') : '', notes ? 'note' : ''].filter(Boolean).join(' e ') || 'Facoltative' },
    4: { done: false, summary: '' },
  };
}

export interface ReviewLine { id: string; name: string; detail: string; amountCents: number | null }

/** Lines for the review list, priced by the same domain functions as totals and PDF. */
export function reviewLines(quote: Quote): ReviewLine[] {
  if (quote.type === QuoteType.INTERNI) {
    return (quote.rooms ?? []).map(room => {
      const { totalCents, issues } = roomRows(room);
      return { id: room.id, name: room.name || 'Ambiente senza nome', detail: issues[0] ?? '', amountCents: issues.length ? null : totalCents };
    });
  }
  return (quote.workItems ?? []).map(item => ({
    id: item.id, name: item.name?.trim() || 'Voce senza descrizione', detail: item.title?.trim() ?? '', amountCents: workLine(item).amountCents,
  }));
}

/** One wording for the three quote types, shared by the creation dialog and the editor. */
export const QUOTE_TYPE_COPY: Record<QuoteType, { label: string; description: string }> = {
  [QuoteType.INTERNI]: { label: 'Interni · pareti e soffitti', description: 'Calcola le superfici stanza per stanza' },
  [QuoteType.ESTERNI]: { label: 'Esterni · facciate', description: 'Indica i metri quadrati e le lavorazioni' },
  [QuoteType.GENERICA]: { label: 'Generico · altri lavori', description: 'Ripristini e finiture a corpo, a ore o a m²' },
};
