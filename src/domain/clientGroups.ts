import type { Quote, QuoteType } from '../../types.ts';
import { STATE_LABELS, CLIENT_STATES, type ClientSituation } from './clientPipeline.ts';
import { matchKey } from './quote.ts';
import { quoteDay, TYPE_LABELS } from './quoteArchive.ts';

/** «Raggruppa per» of the client list. Pure: groups what is already filtered and ordered, and keeps that order inside each group. */
export const GROUPINGS = ['none', 'state', 'city', 'type', 'month'] as const;
export type Grouping = typeof GROUPINGS[number];
export const GROUPING_LABELS: Record<Grouping, string> = {
  none: 'Nessun gruppo', state: 'Situazione', city: 'Città', type: 'Tipo di lavoro', month: 'Mese ultimo preventivo',
};
export const isGrouping = (value: unknown): value is Grouping => GROUPINGS.includes(value as Grouping);

type Groupable = { info: { id: string; city?: string }; quotes: readonly Pick<Quote, 'type' | 'date' | 'createdAt'>[]; unreadableQuotes?: readonly unknown[] };
export interface ClientGroup<C> { key: string; label: string; clients: C[] }

/** Where a client goes: `order` sorts the groups, strings alphabetically. What is missing always comes last. */
interface Place { key: string; label: string; order: number | string }
const LAST = Number.POSITIVE_INFINITY;
const TYPES = Object.keys(TYPE_LABELS) as QuoteType[];

function placeOf(client: Groupable, by: Exclude<Grouping, 'none'>, situations: ReadonlyMap<string, ClientSituation>): Place {
  if (by === 'state') {
    const state = situations.get(client.info.id)?.state;
    return state ? { key: state, label: STATE_LABELS[state], order: CLIENT_STATES.indexOf(state) } : { key: '', label: 'Situazione non disponibile', order: LAST };
  }
  if (by === 'city') {
    const label = client.info.city?.trim();
    return label ? { key: matchKey(label), label, order: label } : { key: '', label: 'Senza città', order: LAST };
  }
  // The kind of work and the month are those of the latest quote: a client is in one group only.
  const last = client.quotes.reduce<Groupable['quotes'][number] | null>((best, quote) => !best || quoteDay(quote) > quoteDay(best) ? quote : best, null);
  if (!last) return client.unreadableQuotes?.length ? { key: 'unreadable', label: 'Preventivo non leggibile', order: LAST } : { key: '', label: STATE_LABELS.none, order: LAST };
  if (by === 'type') {
    const label = TYPE_LABELS[last.type];
    return label ? { key: last.type, label, order: TYPES.indexOf(last.type) } : { key: 'other', label: 'Altri lavori', order: TYPES.length };
  }
  const day = quoteDay(last);
  if (!(day > 0)) return { key: 'undated', label: 'Senza data', order: LAST };
  const date = new Date(day);
  const month = date.getUTCFullYear() * 12 + date.getUTCMonth();
  const label = date.toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { key: String(month), label: label[0].toLocaleUpperCase('it-IT') + label.slice(1), order: -month };
}

export function groupClients<C extends Groupable>(clients: readonly C[], by: Grouping, situations: ReadonlyMap<string, ClientSituation>): ClientGroup<C>[] {
  if (by === 'none') return [{ key: 'all', label: '', clients: [...clients] }];
  const groups = new Map<string, ClientGroup<C> & { order: number | string }>();
  for (const client of clients) {
    const { key, label, order } = placeOf(client, by, situations);
    const group = groups.get(key);
    if (group) group.clients.push(client);
    else groups.set(key, { key, label, order, clients: [client] });
  }
  return [...groups.values()].sort((a, b) => {
    if (typeof a.order === 'string' && typeof b.order === 'string') return a.order.localeCompare(b.order, 'it');
    if (typeof a.order === 'string') return -1;
    if (typeof b.order === 'string') return 1;
    return a.order === b.order ? 0 : a.order - b.order;
  }).map(({ key, label, clients: members }) => ({ key, label, clients: members }));
}

/** The first `limit` clients across the groups; a group's own size is counted before the cut. */
export function firstOfGroups<C>(groups: readonly ClientGroup<C>[], limit: number): (ClientGroup<C> & { total: number })[] {
  let left = limit;
  return groups.flatMap(group => {
    if (left <= 0) return [];
    const clients = group.clients.slice(0, left);
    left -= clients.length;
    return [{ ...group, clients, total: group.clients.length }];
  });
}
