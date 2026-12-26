// Home «Da fare» and the three numbers (#64, #66 ridotte). Pure: built from the quotes already on
// the device plus the commercial state. It is not revenue: amounts are those of the quotes sent,
// each on the VAT basis declared to the customer, and different bases are never added together.
import type { Client, Quote } from '../../types';
import type { DeliveryRow } from './delivery.ts';
import { undeliveredQuoteIds } from './delivery.ts';
import { daysBetween, expiryLabel, EXPIRING_WITHIN_DAYS, isDue, isOverdue } from './followUp.ts';
import { addDays, daysAgo, isIsoDate, romeDate, type QuoteStatusRecord } from './quoteLifecycle.ts';
import { cents, quoteLabel } from './quote.ts';

export const ACCEPTED_WINDOW_DAYS = 30;

export interface CommercialRecord extends QuoteStatusRecord {
  followUpOn?: string | null;
  followUpSnoozed?: boolean;
  /** User id of who makes the call. */
  followUpAssignee?: string | null;
  /** Totals of the last sent revision, in cents (what the customer received). */
  totals?: { net?: number | null; gross?: number | null } | null;
}

export type VatBasis = 'esclusa' | 'inclusa' | 'senza';
export const BASIS_LABELS: Record<VatBasis, string> = { esclusa: 'IVA esclusa', inclusa: 'IVA inclusa', senza: 'senza IVA (forfettario)' };
export interface Amount { cents: number; basis: VatBasis }

export interface CommercialQuote {
  quoteId: string;
  clientName: string;
  subject?: string;
  title: string;
  record: CommercialRecord;
  amount: Amount | null;
}

/** null when the figure cannot be known on this device (index-only quote without sent totals). */
export function amountOf(quote: Quote, record: CommercialRecord): Amount | null {
  const forfait = quote.pricing?.vat.mode === 'forfettario';
  const net = record.totals?.net;
  if (typeof net === 'number') {
    const gross = record.totals?.gross;
    return typeof gross === 'number' && gross !== net ? { cents: gross, basis: 'inclusa' } : { cents: net, basis: forfait ? 'senza' : 'esclusa' };
  }
  if ((quote as unknown as Record<string, unknown>).__mylloIndexShell === true) return null;
  return { cents: cents(quote.totalCost), basis: quote.pricing?.vat.mode === 'rate' ? 'inclusa' : forfait ? 'senza' : 'esclusa' };
}

/** Quotes on the device that have a commercial state (no state = draft = nothing to say). */
export function commercialQuotes(clients: readonly Client[], records: ReadonlyMap<string, CommercialRecord>): CommercialQuote[] {
  return clients.flatMap(({ info, quotes }) => quotes.flatMap(quote => {
    const record = records.get(quote.id);
    return record && record.status !== 'draft'
      ? [{ quoteId: quote.id, clientName: info.name, subject: quote.subject, title: quote.subject || `Preventivo ${quoteLabel(quote)}`, record, amount: amountOf(quote, record) }]
      : [];
  }));
}

/** One sum per VAT basis; null if any figure is unknown (a partial total would understate). */
export function sumByBasis(quotes: readonly CommercialQuote[]): Amount[] | null {
  const sums = new Map<VatBasis, number>();
  for (const { amount } of quotes) {
    if (!amount) return null;
    sums.set(amount.basis, (sums.get(amount.basis) ?? 0) + amount.cents);
  }
  return (Object.keys(BASIS_LABELS) as VatBasis[]).flatMap(basis => sums.get(basis) ? [{ basis, cents: sums.get(basis)! }] : []);
}

export interface CommercialStats {
  awaiting: { quotes: CommercialQuote[]; amounts: Amount[] | null; oldestDays: number | null };
  accepted: { quotes: CommercialQuote[]; amounts: Amount[] | null };
  callToday: { quotes: CommercialQuote[] };
}

const open = (q: CommercialQuote) => q.record.status === 'sent' && !q.record.archivedAt;
const sentDay = (q: CommercialQuote) => q.record.lastSentAt ? romeDate(q.record.lastSentAt) : null;
const byFollowUp = (a: CommercialQuote, b: CommercialQuote) => (a.record.followUpOn ?? '').localeCompare(b.record.followUpOn ?? '');

/** null = nothing was ever sent: the screen invites instead of showing zeros. */
export function commercialStats(quotes: readonly CommercialQuote[], now: Date | number = Date.now()): CommercialStats | null {
  if (!quotes.length) return null;
  const today = romeDate(now);
  const since = addDays(today, -(ACCEPTED_WINDOW_DAYS - 1));
  const awaiting = quotes.filter(open).sort((a, b) => (sentDay(a) ?? '').localeCompare(sentDay(b) ?? ''));
  const accepted = quotes.filter(q => q.record.status === 'accepted' && !!q.record.statusChangedAt && romeDate(q.record.statusChangedAt) >= since);
  const oldest = awaiting.map(sentDay).find(Boolean);
  return {
    awaiting: { quotes: awaiting, amounts: sumByBasis(awaiting), oldestDays: oldest ? daysBetween(oldest, today) : null },
    accepted: { quotes: accepted, amounts: sumByBasis(accepted) },
    callToday: { quotes: awaiting.filter(q => isDue(q.record.followUpOn, now)).sort(byFollowUp) },
  };
}

export type TodoKind = 'follow-up' | 'expiring' | 'undelivered';
export interface TodoItem {
  id: string;
  kind: TodoKind;
  quoteId: string;
  clientName: string;
  subject?: string;
  /** YYYY-MM-DD, Italian day. */
  dueOn: string;
  overdue: boolean;
  label: string;
  /** User id of who makes the call. */
  assignee?: string;
}

/** «Da fare»: follow-ups due or late, offers expiring within 3 days, emails that did not arrive. */
export function todoItems(quotes: readonly CommercialQuote[], deliveries: readonly DeliveryRow[], now: Date | number = Date.now()): TodoItem[] {
  const today = romeDate(now);
  const failed = new Set(undeliveredQuoteIds(deliveries));
  const item = (q: CommercialQuote, kind: TodoKind, dueOn: string, label: string, overdue = false): TodoItem =>
    ({ id: `${kind}:${q.quoteId}`, kind, quoteId: q.quoteId, clientName: q.clientName, ...(q.subject ? { subject: q.subject } : {}), dueOn, overdue, label, ...(kind === 'follow-up' && q.record.followUpAssignee ? { assignee: q.record.followUpAssignee } : {}) });
  const waiting = quotes.filter(open);
  const calls = waiting.filter(q => isDue(q.record.followUpOn, now)).sort(byFollowUp).map(q => {
    const late = isOverdue(q.record.followUpOn, now);
    const sent = q.record.lastSentAt ? ` · inviato ${daysAgo(q.record.lastSentAt, now)}` : '';
    const delay = late ? ` · in ritardo di ${daysBetween(q.record.followUpOn!, today) === 1 ? '1 giorno' : `${daysBetween(q.record.followUpOn!, today)} giorni`}` : '';
    return item(q, 'follow-up', q.record.followUpOn!, `Richiama ${q.clientName}${sent}${delay}`, late);
  });
  const expiring = waiting.filter(q => {
    const until = q.record.validUntil;
    if (!isIsoDate(until)) return false;
    const left = daysBetween(today, until);
    return left >= 0 && left <= EXPIRING_WITHIN_DAYS;
  }).sort((a, b) => a.record.validUntil!.localeCompare(b.record.validUntil!))
    .map(q => item(q, 'expiring', q.record.validUntil!, expiryLabel(q.record.validUntil!, now)));
  // An accepted or refused offer no longer needs the email to be resent.
  const undelivered = quotes.filter(q => failed.has(q.quoteId) && !q.record.archivedAt && q.record.status === 'sent')
    .map(q => item(q, 'undelivered', today, 'Email non consegnata'));
  return [...calls, ...expiring, ...undelivered];
}

export interface TodoRow {
  quoteId: string;
  clientName: string;
  subject?: string;
  overdue: boolean;
  /** A follow-up is due: «Fatto» and «Rimanda» apply. */
  followUp: boolean;
  /** Why the row is here, in plain words: «Da richiamare oggi · Scade domani». */
  reason: string;
  assignee?: string;
}

// The customer never received it, then who is waiting for a call, then what is about to expire.
const URGENCY: Record<TodoKind, number> = { undelivered: 0, 'follow-up': 1, expiring: 2 };

/** One row per quote, most urgent first (#220): a quote with two reasons says both, once. */
export function todoRows(items: readonly TodoItem[], now: Date | number = Date.now()): TodoRow[] {
  const today = romeDate(now);
  const reasonOf = ({ kind, dueOn, overdue, label }: TodoItem) => {
    if (kind === 'undelivered') return 'Email non arrivata: controlla l’indirizzo';
    if (kind === 'expiring') return label;
    const late = daysBetween(dueOn, today);
    return overdue ? `Da richiamare · in ritardo di ${late === 1 ? '1 giorno' : `${late} giorni`}` : 'Da richiamare oggi';
  };
  const rows = new Map<string, TodoRow>();
  for (const item of [...items].sort((a, b) => URGENCY[a.kind] - URGENCY[b.kind])) {
    const row = rows.get(item.quoteId);
    const followUp = item.kind === 'follow-up';
    rows.set(item.quoteId, {
      quoteId: item.quoteId, clientName: item.clientName, ...(item.subject ? { subject: item.subject } : {}),
      overdue: item.overdue || !!row?.overdue,
      followUp: followUp || !!row?.followUp,
      ...(item.assignee || row?.assignee ? { assignee: item.assignee ?? row!.assignee } : {}),
      reason: row ? `${row.reason} · ${reasonOf(item)}` : reasonOf(item),
    });
  }
  return [...rows.values()];
}

export type UpcomingRow = Omit<TodoRow, 'overdue'>;
export interface UpcomingDay {
  /** YYYY-MM-DD, Italian day. */
  on: string;
  rows: UpcomingRow[];
}

/** What comes after today, by date: follow-ups already set, and offers whose expiry is not in «Da fare» yet. Empty days are left out. */
export function upcomingDays(quotes: readonly CommercialQuote[], now: Date | number = Date.now()): UpcomingDay[] {
  const today = romeDate(now);
  const days = new Map<string, Map<string, UpcomingRow>>();
  const add = (q: CommercialQuote, on: string, followUp: boolean, reason: string) => {
    const rows = days.get(on) ?? new Map<string, UpcomingRow>();
    const row = rows.get(q.quoteId);
    rows.set(q.quoteId, {
      quoteId: q.quoteId, clientName: q.clientName, ...(q.subject ? { subject: q.subject } : {}),
      followUp: followUp || !!row?.followUp, reason: row ? `${row.reason} · ${reason}` : reason,
    });
    days.set(on, rows);
  };
  const waiting = quotes.filter(open);
  for (const q of waiting) if (isIsoDate(q.record.followUpOn) && q.record.followUpOn > today) add(q, q.record.followUpOn, true, 'Da richiamare');
  for (const q of waiting) {
    const until = q.record.validUntil;
    if (isIsoDate(until) && daysBetween(today, until) > EXPIRING_WITHIN_DAYS) add(q, until, false, 'Scade il preventivo');
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([on, rows]) => ({ on, rows: [...rows.values()] }));
}
