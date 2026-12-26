import type { Quote, QuoteType } from '../../types.ts';
import { matchKey } from './quote.ts';
import { periodStart, quoteDay, TYPE_LABELS, type QuoteTypeFilter } from './quoteArchive.ts';

/** «Filtra» of the client list: town, kind of work, how long since the last quote. Pure, from data already on the device. */
export const LAST_QUOTE = ['all', 'recent', 'old', 'never'] as const;
export type LastQuote = typeof LAST_QUOTE[number];
export const LAST_QUOTE_LABELS: Record<LastQuote, string> = {
  all: 'Qualsiasi data', recent: 'Negli ultimi 3 mesi', old: 'Più di 6 mesi fa', never: 'Nessun preventivo',
};

export const TASK_FILTERS = ['all', 'open', 'due'] as const;
export type TaskFilter = typeof TASK_FILTERS[number];
export const TASK_FILTER_LABELS: Record<TaskFilter, string> = { all: 'Con o senza', open: 'Da fare', due: 'Oggi o scadute' };

/** `city` is a matchKey, '' = every town. */
export interface ClientFilters { city: string; type: QuoteTypeFilter; last: LastQuote; /** Absent (a view saved before it existed) = all. */ task?: TaskFilter }
export const NO_CLIENT_FILTERS: ClientFilters = { city: '', type: 'all', last: 'all', task: 'all' };
export const activeFilterCount = (f: ClientFilters) => Number(!!f.city) + Number(f.type !== 'all') + Number(f.last !== 'all') + Number(!!f.task && f.task !== 'all');

type Filterable = { info: { id?: string; city?: string }; quotes: readonly Pick<Quote, 'type' | 'date' | 'createdAt'>[]; unreadableQuotes?: readonly unknown[] };

/** Towns in use, once each whatever the capitals and accents, in alphabetical order. */
export function clientCities(clients: readonly Pick<Filterable, 'info'>[]): { value: string; label: string }[] {
  const cities = new Map<string, string>();
  for (const { info } of clients) {
    const label = info.city?.trim();
    const value = label ? matchKey(label) : '';
    if (value && !cities.has(value)) cities.set(value, label!);
  }
  return [...cities].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'it'));
}

export function filterClients<C extends Filterable>(clients: readonly C[], filters: ClientFilters, now: Date = new Date(), tasks?: ReadonlyMap<string, { due: boolean }>): C[] {
  if (!activeFilterCount(filters)) return [...clients];
  const recent = periodStart('90d', now)!;
  const old = Date.UTC(now.getFullYear(), now.getMonth() - 6, now.getDate());
  return clients.filter(({ info, quotes, unreadableQuotes }) => {
    if (filters.city && matchKey(info.city?.trim() || '') !== filters.city) return false;
    if (filters.type !== 'all' && !quotes.some(quote => quote.type === filters.type)) return false;
    if (filters.task && filters.task !== 'all') {
      const next = tasks?.get(info.id ?? '');
      if (!next || (filters.task === 'due' && !next.due)) return false;
    }
    if (filters.last === 'all') return true;
    // A quote that cannot be read is still a quote, of unknown date.
    if (filters.last === 'never') return !quotes.length && !unreadableQuotes?.length;
    const last = Math.max(0, ...quotes.map(quoteDay));
    return last > 0 && (filters.last === 'recent' ? last >= recent : last < old);
  });
}

export function clientFilterSummary(f: ClientFilters, cities: readonly { value: string; label: string }[]): string {
  return [
    f.city ? cities.find(city => city.value === f.city)?.label ?? '' : '',
    f.type !== 'all' ? TYPE_LABELS[f.type as QuoteType] : '',
    f.last === 'never' ? 'nessun preventivo' : f.last !== 'all' ? `ultimo preventivo ${LAST_QUOTE_LABELS[f.last].toLocaleLowerCase('it-IT')}` : '',
    f.task && f.task !== 'all' ? `attività ${f.task === 'due' ? 'di oggi o scadute' : 'da fare'}` : '',
  ].filter(Boolean).join(', ');
}
