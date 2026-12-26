import { QuoteType, type Quote } from '../../types.ts';
import { getPreference, setPreference } from '../services/preferences.ts';
import { customerMatches } from './customer.ts';
import { compareQuotesNewest, dateKey, matchKey, quoteKey } from './quote.ts';
import type { ClientFilters } from './clientFilters.ts';
import type { QuoteStatus } from './quoteLifecycle.ts';

/**
 * Quote archive (#39): search, type/period filters and sort over every client's quotes.
 * Pure functions so the order and the filters are testable without a browser.
 */
export type QuoteTypeFilter = 'all' | QuoteType;
export type QuotePeriod = 'all' | '30d' | '90d' | 'year';
export type QuoteSort = 'newest' | 'oldest' | 'client' | 'amount';

export const QUOTE_SORTS: readonly QuoteSort[] = ['newest', 'oldest', 'client', 'amount'];
export const QUOTE_PERIODS: readonly QuotePeriod[] = ['all', '30d', '90d', 'year'];
export const DEFAULT_QUOTE_SORT: QuoteSort = 'newest';

export const TYPE_LABELS: Record<QuoteType, string> = {
  [QuoteType.INTERNI]: 'Interni',
  [QuoteType.ESTERNI]: 'Esterni',
  [QuoteType.GENERICA]: 'Altri lavori',
};
export const PERIOD_LABELS: Record<QuotePeriod, string> = {
  all: 'Tutte le date', '30d': 'Ultimi 30 giorni', '90d': 'Ultimi 3 mesi', year: 'Quest’anno',
};
export const SORT_LABELS: Record<QuoteSort, string> = {
  newest: 'Più recenti', oldest: 'Meno recenti', client: 'Cliente A–Z', amount: 'Importo più alto',
};

export type QuoteStatusFilter = 'all' | QuoteStatus;
export const STATUS_FILTER_LABELS: Record<QuoteStatusFilter, string> = {
  all: 'Tutti', draft: 'Da inviare', sent: 'In attesa', accepted: 'Accettati', rejected: 'Rifiutati',
};

/** `status` absent = every state (the server or the session may not know any). */
export interface QuoteFilters { type: QuoteTypeFilter; period: QuotePeriod; status?: QuoteStatusFilter }
export const NO_FILTERS: QuoteFilters = { type: 'all', period: 'all' };
export const hasFilters = (f: QuoteFilters) => f.type !== 'all' || f.period !== 'all' || (f.status ?? 'all') !== 'all';
/** Filters kept behind «Filtri»: the state is always in sight. */
export const hiddenFilterCount = (f: QuoteFilters) => Number(f.type !== 'all') + Number(f.period !== 'all');
/** State of a quote for the filter; null = unknown, never matched by a specific state. */
export type StatusOf = (quoteId: string) => QuoteStatus | null;

type ArchiveClient = { info: { id: string; name: string; city?: string; phone?: string; email?: string }; quotes: Quote[] };
export interface ArchiveRow<C extends ArchiveClient = ArchiveClient> { client: C; quote: Quote }

const DAY = 86_400_000;

/** Document day of a quote (UTC midnight); legacy rows without a readable date fall back to createdAt, then 0. */
export function quoteDay(q: Pick<Quote, 'date' | 'createdAt'>): number {
  const day = dateKey(q.date || '');
  if (day) return day;
  const created = Date.parse(q.createdAt || '');
  return Number.isFinite(created) ? created - (created % DAY) : 0;
}

/** Inclusive lower bound (UTC day) of a period relative to `now`; null = no bound. */
export function periodStart(period: QuotePeriod, now: Date): number | null {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  switch (period) {
    case 'all': return null;
    case '30d': return today - 29 * DAY;
    case '90d': return today - 89 * DAY;
    case 'year': return Date.UTC(now.getFullYear(), 0, 1);
  }
}

/** A client match keeps all its quotes; otherwise the quote must match by number, subject or type. */
export function searchRows<C extends ArchiveClient>(clients: readonly C[], query: string): ArchiveRow<C>[] {
  const term = matchKey(query);
  return clients.flatMap(client => {
    const all = !term || customerMatches(client.info, query);
    return client.quotes.filter(q => all || quoteKey(q).includes(term)).map(quote => ({ client, quote }));
  });
}

export function filterRows<R extends ArchiveRow>(rows: readonly R[], filters: QuoteFilters, now: Date = new Date(), statusOf?: StatusOf): R[] {
  const from = periodStart(filters.period, now);
  const status = statusOf ? filters.status ?? 'all' : 'all';
  return rows.filter(({ quote }) =>
    (status === 'all' || statusOf!(quote.id) === status) &&
    (filters.type === 'all' || quote.type === filters.type) &&
    (from === null || quoteDay(quote) >= from));
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cents = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100);

/** Stable order: the chosen key, then newest first (document day, createdAt, id). */
export function compareRows(sort: QuoteSort, a: ArchiveRow, b: ArchiveRow): number {
  const newest = compareQuotesNewest(a.quote, b.quote);
  switch (sort) {
    case 'newest': return newest;
    case 'oldest': return -newest;
    case 'client': return cmp(matchKey(a.client.info.name || ''), matchKey(b.client.info.name || '')) || cmp(a.client.info.id, b.client.info.id) || newest;
    case 'amount': return cents(b.quote.totalCost) - cents(a.quote.totalCost) || newest;
  }
}

export const sortRows = <R extends ArchiveRow>(rows: readonly R[], sort: QuoteSort): R[] => [...rows].sort((a, b) => compareRows(sort, a, b));

export function archiveRows<C extends ArchiveClient>(clients: readonly C[], query: string, filters: QuoteFilters, sort: QuoteSort, now?: Date, statusOf?: StatusOf): ArchiveRow<C>[] {
  return sortRows(filterRows(searchRows(clients, query), filters, now, statusOf), sort);
}

/** "18 dic 2026" from the stored document date ("18/12/2026", ISO or legacy); the raw text when unreadable. */
export function displayDate(q: Pick<Quote, 'date' | 'createdAt'>): string {
  const day = quoteDay(q);
  if (!day) return q.date || '';
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(day).replace('.', '');
}

/** Short summary of what narrows the list, for the result line ("Esterni · ultimi 30 giorni"). */
export function filterSummary(f: QuoteFilters): string {
  return [f.status && f.status !== 'all' ? STATUS_FILTER_LABELS[f.status] : '', f.type !== 'all' ? TYPE_LABELS[f.type] : '', f.period !== 'all' ? PERIOD_LABELS[f.period].toLocaleLowerCase('it-IT') : '']
    .filter(Boolean).join(' · ');
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Preferences. The sort is a durable UI preference per account; filters and scroll only
// live for the session (in memory), so returning from a quote restores the same view
// without hiding quotes on the next visit.
export const isQuoteSort = (v: unknown): v is QuoteSort => QUOTE_SORTS.includes(v as QuoteSort);
export const quoteSortKey = (userId: string | null | undefined) => `quoteSort:${userId || 'anon'}`;
export function readQuoteSort(userId: string | null | undefined): QuoteSort {
  const v = getPreference(quoteSortKey(userId));
  return isQuoteSort(v) ? v : DEFAULT_QUOTE_SORT;
}
export const persistQuoteSort = (userId: string | null | undefined, sort: QuoteSort) => setPreference(quoteSortKey(userId), sort);

type View = { filters?: QuoteFilters; scroll?: number; clientFilter?: string; clientFilters?: ClientFilters; shown?: number };
const views = new Map<string, View>();
export const readView = (scope: string) => views.get(scope) ?? {};
export const writeView = (scope: string, patch: View) =>
  views.set(scope, { ...readView(scope), ...patch });
export const resetViews = () => views.clear();

/** Customer created from the quote dialog: name and optional phone, the rest is completed later in the client form. */
export const inlineClientInfo = (id: string, name: string, phone = '') => ({
  id, name: name.trim(), address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: phone.trim(), createdAt: '',
});
