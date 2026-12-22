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

// The searchable text of a customer is normalised once per record, not once per keystroke (1000 clients, #49).
const haystacks = new WeakMap<object, { text: string; key: string }>();
function haystack(info: { name: string; city?: string; phone?: string; email?: string }): string {
  const text = [info.name, info.city, info.phone, info.email].join(' ');
  const hit = haystacks.get(info);
  if (hit && hit.text === text) return hit.key;
  const key = matchKey(text);
  haystacks.set(info, { text, key });
  return key;
}

export function customerMatches(info: { name: string; city?: string; phone?: string; email?: string }, query: string): boolean {
  const term = matchKey(query);
  return haystack(info).includes(term) || phoneMatches(info.phone, query);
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

/* ---------- Customer form (#40) ---------- */

export type CustomerKind = 'person' | 'company';

const COMPANY_FORM = /(?:^|[\s,])(?:s\.?\s?r\.?\s?l\.?s?|s\.?\s?p\.?\s?a\.?|s\.?\s?n\.?\s?c\.?|s\.?\s?a\.?\s?s\.?|s\.?\s?c\.?\s?r\.?\s?l\.?|gmbh|ltd|llc|inc|sarl|b\.?v\.?|ditta|impresa|coop(?:erativa)?|societ[àa]|studio|edil\w*)(?=[\s,.]|$)/iu;

/** Persisted data has no person/company flag: infer it so editing opens in the right mode. */
export function inferCustomerKind(info: { name?: string; taxId?: string }): CustomerKind {
  if (/^\d{11}$/.test((info.taxId || '').replace(/[\s.-]/g, '').replace(/^IT/i, ''))) return 'company';
  return COMPANY_FORM.test(info.name || '') ? 'company' : 'person';
}

/** Empty is valid (optional field). A mailbox, an @ and a dotted domain; internationalised text allowed. */
export function validCustomerEmail(email: string): boolean {
  const value = email.trim();
  return !value || /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(value);
}

/** Empty is valid. Free text such as "+39 333 1234567 int. 2" is fine; fewer than 5 digits is a typo. */
export function validCustomerPhone(phone: string): boolean {
  const value = phone.trim();
  return !value || value.replace(/\D/g, '').length >= 5;
}

/** Accent-insensitive, whitespace-collapsed: "Ésempio  Demo" matches "esempio demo". */
const dupNameKey = (value: string) => matchKey(value).replace(/\s+/g, ' ');
const phoneKey = (phone?: string) => {
  const digits = (phone || '').replace(/\D/g, '').replace(/^00/, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
};

/** Normalised values compared by the duplicate hints (empty = not comparable). */
export function duplicateKeys(client: { name: string; email?: string; phone?: string }): Record<DuplicateReason, string> {
  const phone = phoneKey(client.phone);
  return { name: dupNameKey(client.name), email: (client.email || '').trim().toLowerCase(), phone: phone.length >= 7 ? phone : '' };
}

export type DuplicateReason = 'name' | 'email' | 'phone';
export interface CustomerDuplicate<T> { client: T; reasons: DuplicateReason[] }

/** Non-blocking hints: same name, email or phone as another customer (ids in `exclude` are the form's own). */
export function findCustomerDuplicates<T extends ClientLike>(
  existing: readonly T[],
  draft: { name: string; email?: string; phone?: string },
  exclude: readonly (string | undefined)[] = [],
): CustomerDuplicate<T>[] {
  const name = dupNameKey(draft.name);
  const email = (draft.email || '').trim().toLowerCase();
  const phone = phoneKey(draft.phone);
  const found: CustomerDuplicate<T>[] = [];
  for (const client of existing) {
    if (client.id && exclude.includes(client.id)) continue;
    const reasons: DuplicateReason[] = [];
    if (name && dupNameKey(client.name) === name) reasons.push('name');
    if (email && (client.email || '').trim().toLowerCase() === email) reasons.push('email');
    if (phone.length >= 7 && phoneKey(client.phone) === phone) reasons.push('phone');
    if (reasons.length) found.push({ client, reasons });
  }
  return found;
}
