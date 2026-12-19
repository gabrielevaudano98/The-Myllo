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
