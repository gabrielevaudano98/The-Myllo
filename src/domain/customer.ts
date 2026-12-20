import { matchKey } from './quote.ts';

export const normalizeCustomerName = (name: string) => name.trim();
export const validCustomerName = (name: string) => normalizeCustomerName(name).length > 0;

// Treat only phone-shaped searches as telephone numbers; quote identifiers retain text matching.
export function phoneMatches(phone: string | undefined, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed || !/^[+\d\s().-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length > 0 && (phone || '').replace(/\D/g, '').includes(digits);
}

export function customerMatches(info: { name: string; city?: string; phone?: string; email?: string }, query: string): boolean {
  const term = matchKey(query);
  return matchKey([info.name, info.city, info.phone, info.email].join(' ')).includes(term) || phoneMatches(info.phone, query);
}

type ClientLike = { id?: string; name: string; city?: string; phone?: string; email?: string };
const nameKey = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** City and the most relevant contact, never empty so homonyms stay distinguishable. */
export function customerDescriptor(info: ClientLike): string {
  const contact = info.phone?.trim() || info.email?.trim() || 'nessun contatto';
  return [info.city?.trim(), contact].filter(Boolean).join(' · ');
}

/** Ids of customers sharing a name with another customer (real homonyms, distinct IDs). */
export function homonymIds(clients: ClientLike[]): Set<string> {
  const byName = new Map<string, string[]>();
  for (const c of clients) if (c.id) byName.set(nameKey(c.name), [...(byName.get(nameKey(c.name)) || []), c.id]);
  return new Set([...byName.values()].filter(ids => ids.length > 1).flat());
}
