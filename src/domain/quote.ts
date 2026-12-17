import { QuoteType, type Quote } from '../../types';

const cents = (n: number) => Math.round(n * 100);
export function totals(q: Quote) {
  const amount = q.type === QuoteType.INTERNI
    ? (q.rooms ?? []).reduce((sum, room) => sum + cents(room.roomTotalCost ?? 0), 0)
    : (q.workItems ?? []).reduce((sum, item) => sum + cents((item.price ?? 0) * (item.qty ?? 1)), 0);
  return { subtotal: amount / 100, totalCost: Math.max(0, amount - cents(q.discount ?? 0)) / 100 };
}

export function priced(q: Quote): Quote {
  return { ...q, totalCost: totals(q).totalCost };
}

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
export const money = (amount: number) => euro.format(amount);

export const matchKey = (s: string) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const quoteLabel = (q: Quote) => q.quoteNumber || '#' + q.id.slice(0, 6).toUpperCase();
export const quoteKey = (q: Quote) => matchKey([quoteLabel(q), q.subject, q.type].join(' '));

export function dateKey(s: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return parts ? Date.UTC(+parts[3], +parts[2]-1, +parts[1]) : Date.parse(s) || 0;
}
