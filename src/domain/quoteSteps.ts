import { QuoteType, type Quote } from '../../types.ts';
import { roomRows } from './roomLines.ts';
import { workLine } from './quote.ts';
import type { DeliveryChecks, DeliveryIssue } from './deliveryChecks.ts';

/**
 * Quote editor path (#44, #134): the same four steps for every quote type.
 * Pure rules only (labels, per-step validation, resume); amounts come from domain/quote.
 */
export type QuoteStep = 1 | 2 | 3 | 4;
export const QUOTE_STEPS: readonly QuoteStep[] = [1, 2, 3, 4];
/** The page of the PDF with its texts, and the last step. */
export const DOCUMENT_STEP: QuoteStep = 3;
export const SEND_STEP: QuoteStep = 4;

export interface StepCopy {
  /** Short stepper label (fits four columns at 320px). */
  label: string;
  /** Step heading inside the editor. */
  title: string;
  /** Verb-first name of the button that leads here from the previous step. */
  enter: string;
}

const WORK_TITLE: Record<QuoteType, string> = {
  [QuoteType.INTERNI]: 'Stanze e misure',
  [QuoteType.ESTERNI]: 'Facciata e lavorazioni',
  [QuoteType.GENERICA]: 'Lavori da fare',
};

export function stepCopy(step: QuoteStep, type: QuoteType): StepCopy {
  switch (step) {
    case 1: return { label: 'Lavori', title: WORK_TITLE[type] ?? WORK_TITLE[QuoteType.GENERICA], enter: 'Torna ai lavori' };
    case 2: return { label: 'Prezzi', title: 'Prezzi', enter: 'Prosegui ai prezzi' };
    case 3: return { label: 'Documento', title: 'Documento', enter: 'Prosegui al documento' };
    case 4: return { label: 'Invia', title: 'Controlla e invia', enter: 'Prosegui all’invio' };
  }
}

export interface StepInput {
  /** False while the quote has no rooms or work rows: it always opens on Lavori. */
  hasWork?: boolean;
  /** Discount error from domain validation (or unparsable field text). */
  discountError?: string | null;
}

export interface StepIssue {
  step: QuoteStep;
  /** DOM id of the field to focus. */
  field: string;
  message: string;
}

/** What blocks leaving a step forward. A missing title never stops the work: it is asked before sending (`sendIssues`). */
export function stepIssue(step: QuoteStep, input: StepInput): StepIssue | null {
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

export const nextStep = (step: QuoteStep): QuoteStep | null => (step < SEND_STEP ? (step + 1) as QuoteStep : null);
export const previousStep = (step: QuoteStep): QuoteStep | null => (step > 1 ? (step - 1) as QuoteStep : null);

/**
 * Device-only UI state: the last step per document, never document data. New prefix since the
 * path has four steps with the document: a value kept by an older version would open the wrong one.
 */
export const stepStorageKey = (quoteId: string) => `myllo:quote-fase:${quoteId}`;
export function parseStoredStep(raw: string | null | undefined): QuoteStep {
  const value = Number(raw);
  return value === 2 || value === 3 || value === 4 ? value : 1;
}

/**
 * Step to reopen a document on: the stored one, unless there is no work yet or an earlier step
 * now blocks it, so resuming never skips validation.
 */
export function resumeStep(stored: QuoteStep, input: StepInput): QuoteStep {
  if (input.hasWork === false) return 1;
  return blockingIssue(1, stored, input)?.step ?? stored;
}

export const hasWork = (quote: Quote): boolean =>
  (quote.type === QuoteType.INTERNI ? quote.rooms ?? [] : quote.workItems ?? []).length > 0;

export const SUBJECT_REQUIRED = 'Manca il titolo del lavoro, ad esempio «Tinteggiatura appartamento».';

/** What to fix before sending: the delivery checks plus the title of the job. */
export interface SendIssue extends Omit<DeliveryIssue, 'target'> {
  target: DeliveryIssue['target'] | 'subject' | 'price';
  /** Work row the issue is about. */
  itemId?: string;
}
export function sendIssues(checks: Pick<DeliveryChecks, 'errors' | 'warnings'>, subject: string | undefined): { errors: SendIssue[]; warnings: SendIssue[] } {
  const errors: SendIssue[] = [...checks.errors];
  if (!(subject ?? '').trim()) errors.unshift({ id: 'subject', severity: 'error', target: 'subject', message: SUBJECT_REQUIRED });
  // The missing address is asked where it is needed, inside the email channel.
  return { errors, warnings: checks.warnings.filter(issue => issue.target !== 'client-email') };
}

/**
 * Work that would reach the client at 0 €. It can be meant (a free extra), so it never blocks: it is said
 * before sending, with the way to fix it. `total` is what the client reads, null while it cannot be computed.
 */
export function priceWarnings(quote: Quote, total: number | null): SendIssue[] {
  const missing = (name: string) => `${name} non ha un prezzo.`;
  const isRooms = quote.type === QuoteType.INTERNI;
  const rooms = (isRooms ? quote.rooms ?? [] : []).map(room => ({ room, ...roomRows(room) }));
  const unpriced: SendIssue[] = isRooms
    ? rooms.filter(({ issues }) => !issues.length).flatMap(({ room, rows, totalCents }): SendIssue[] => {
      const issue = (key: string, message: string): SendIssue => ({ id: `price:${room.id}:${key}`, severity: 'warning', target: 'room', roomId: room.id, message });
      const roomName = room.name || 'Stanza senza nome';
      // Walls and ceiling are two rows of the same painting: said once.
      const names = [...new Set(rows.filter(row => !(row.price > 0)).map(row => row.name?.trim() || 'Lavorazione'))];
      if (names.length) return names.map(name => issue(name, `${roomName}: ${missing(`«${name}»`)}`));
      return !rows.length && totalCents === 0 ? [issue('room', missing(`«${roomName}»`))] : [];
    })
    : (quote.workItems ?? []).filter(item => !(item.price > 0))
      .map(item => ({ id: `price:${item.id}`, severity: 'warning', target: 'price', itemId: item.id, message: missing(`«${item.name?.trim() || 'Lavorazione senza descrizione'}»`) }));
  if (unpriced.length || total !== 0 || !hasWork(quote)) return unpriced;
  const worth = isRooms ? rooms.some(({ totalCents }) => totalCents > 0) : (quote.workItems ?? []).some(item => !item.optional && workLine(item).amountCents > 0);
  return [worth
    ? { id: 'price:total', severity: 'warning', target: 'discount', message: 'Il totale è 0,00 €: controlla lo sconto.' }
    : { id: 'price:total', severity: 'warning', target: 'works', message: 'Il totale è 0,00 €: controlla quantità e lavorazioni facoltative.' }];
}

export interface StepProgress { done: boolean; summary: string }

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** «2 testi pronti e note»; empty when there are none. */
function textsSummary(quote: Quote): string {
  const texts = (quote.customModules ?? []).length;
  return [texts ? plural(texts, 'testo pronto', 'testi pronti') : '', (quote.notes ?? '').trim() ? 'note per il cliente' : ''].filter(Boolean).join(' e ');
}

/** Whether each step already holds what it asks for, with a short summary for the stepper and the amounts. */
export function stepProgress(quote: Quote): Record<QuoteStep, StepProgress> {
  const isRooms = quote.type === QuoteType.INTERNI;
  const rooms = quote.rooms ?? [];
  const incomplete = isRooms ? rooms.some(room => roomRows(room).issues.length > 0) : false;
  const workCount = isRooms ? rooms.length : (quote.workItems ?? []).length;
  const texts = textsSummary(quote);
  return {
    1: { done: workCount > 0 && !incomplete,
      summary: workCount === 0 ? (isRooms ? 'Nessuna stanza' : 'Nessuna lavorazione')
        : isRooms ? plural(workCount, 'stanza', 'stanze') : plural(workCount, 'lavorazione', 'lavorazioni') },
    2: { done: Boolean(quote.pricing), summary: '' },
    3: { done: Boolean(texts), summary: texts || 'Facoltativi' },
    4: { done: false, summary: '' },
  };
}

export interface ReviewLine { id: string; name: string; detail: string; amountCents: number | null }

/** Lines for the review list, priced by the same domain functions as totals and PDF. */
export function reviewLines(quote: Quote): ReviewLine[] {
  if (quote.type === QuoteType.INTERNI) {
    return (quote.rooms ?? []).map(room => {
      const { totalCents, issues } = roomRows(room);
      return { id: room.id, name: room.name || 'Stanza senza nome', detail: issues[0] ?? '', amountCents: issues.length ? null : totalCents };
    });
  }
  return (quote.workItems ?? []).map(item => ({
    id: item.id, name: item.name?.trim() || 'Lavorazione senza descrizione', detail: item.title?.trim() ?? '', amountCents: workLine(item).amountCents,
  }));
}

/** One wording for the three quote types, shared by the creation dialog and the editor. */
export const QUOTE_TYPE_COPY: Record<QuoteType, { label: string; description: string }> = {
  [QuoteType.INTERNI]: { label: 'Interni · pareti e soffitti', description: 'Calcola le superfici stanza per stanza' },
  [QuoteType.ESTERNI]: { label: 'Esterni · facciate', description: 'Indica i metri quadrati e le lavorazioni' },
  [QuoteType.GENERICA]: { label: 'Altri lavori', description: 'Ripristini e finiture a corpo, a ore o a m²' },
};
