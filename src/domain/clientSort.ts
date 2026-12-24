import { getPreference, setPreference } from '../services/preferences.ts';
import { matchKey } from './quote.ts';

/** 'follow' = «Da seguire prima»: needs the commercial state, applied by clientPipeline on top of 'newest'. */
export type SortOption = 'newest' | 'oldest' | 'alphabetical' | 'alphabetical_reverse' | 'follow';
export const SORT_OPTIONS: readonly SortOption[] = ['newest', 'oldest', 'alphabetical', 'alphabetical_reverse', 'follow'];
export const DEFAULT_SORT: SortOption = 'newest';

type SortableClient = { info: { id: string; name: string; createdAt?: string } };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const stamp = (c: SortableClient) => Date.parse(c.info.createdAt || '') || 0;
// Normalising a name is the dominant cost of sorting 1000 clients (one per comparison), so it is cached per record.
const nameKeys = new WeakMap<object, { name: string; key: string }>();
const nameKey = (c: SortableClient) => {
  const name = c.info.name || '';
  const hit = nameKeys.get(c.info);
  if (hit && hit.name === name) return hit.key;
  const key = matchKey(name);
  nameKeys.set(c.info, { name, key });
  return key;
};

/** Deterministic order: primary key, then name, then createdAt, then id. Never returns 0 for distinct ids. */
export function compareClients(option: SortOption, a: SortableClient, b: SortableClient): number {
  const byName = cmp(nameKey(a), nameKey(b)) || cmp(a.info.name || '', b.info.name || '');
  const byDate = stamp(a) - stamp(b);
  const byId = cmp(a.info.id, b.info.id);
  switch (option) {
    case 'follow':
    case 'newest': return -byDate || byName || byId;
    case 'oldest': return byDate || byName || byId;
    case 'alphabetical': return byName || byDate || byId;
    case 'alphabetical_reverse': return -byName || -byDate || byId;
  }
}

export const sortClients = <T extends SortableClient>(clients: readonly T[], option: SortOption): T[] =>
  [...clients].sort((a, b) => compareClients(option, a, b));

export const isSortOption = (v: unknown): v is SortOption => SORT_OPTIONS.includes(v as SortOption);
export const sortPreferenceKey = (userId: string | null | undefined) => `clientSort:${userId || 'anon'}`;

/** UI preference only; invalid or missing values fall back to the default. */
export function readSort(userId: string | null | undefined): SortOption {
  const v = getPreference(sortPreferenceKey(userId));
  return isSortOption(v) ? v : DEFAULT_SORT;
}
export const persistSort = (userId: string | null | undefined, option: SortOption): boolean =>
  setPreference(sortPreferenceKey(userId), option);
