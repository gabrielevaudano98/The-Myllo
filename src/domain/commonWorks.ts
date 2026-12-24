/**
 * Frequent works of exterior and other jobs, offered as one-tap chips. Names and units only:
 * Myllo never invents a price. A work with the same name in «I miei prezzi» wins.
 */
import type { WorkItem } from '../../types.ts';
import { normalizeText } from './catalog.ts';

export interface CommonWork { name: string; billing: WorkItem['billing'] }

export const EXTERNAL_WORKS: readonly CommonWork[] = [
  { name: 'Tinteggiatura facciata', billing: 'per_sqm' },
  { name: 'Lavaggio facciata', billing: 'per_sqm' },
  { name: 'Rasatura', billing: 'per_sqm' },
  { name: 'Fissativo', billing: 'per_sqm' },
  { name: 'Ponteggio', billing: 'fixed' },
];

export const OTHER_WORKS: readonly CommonWork[] = [
  { name: 'Verniciatura porte', billing: 'per_piece' },
  { name: 'Smalto ringhiere', billing: 'per_m' },
  { name: 'Cartongesso', billing: 'per_sqm' },
  { name: 'Stuccatura', billing: 'per_sqm' },
  { name: 'Smaltimento', billing: 'fixed' },
];

const sameName = (a: string, b: string) => normalizeText(a) === normalizeText(b);

/** Chips still worth offering: what is already in the quote is left out. */
export const worksToOffer = (works: readonly CommonWork[], items: readonly Pick<WorkItem, 'name'>[]) =>
  works.filter(work => !items.some(item => sameName(item.name ?? '', work.name)));

export const findByName = <T extends { name: string }>(entries: readonly T[], name: string) =>
  entries.find(entry => sameName(entry.name, name));

/** Row of a frequent work without an own price: the price stays empty. */
export const commonWorkRow = (work: CommonWork, area?: number): Omit<WorkItem, 'id'> => ({
  name: work.name, billing: work.billing, price: 0,
  qty: work.billing === 'per_sqm' && area !== undefined && area > 0 ? area : 1,
});
