// Cantieri (#62 C2, migration 0016). Pure: no DOM, no network.
//
// - A customer has any number of cantieri; the anagrafica is never copied.
// - A quote belongs to a cantiere through `workSite.siteId`; its address stays in the quote as the
//   snapshot printed on the PDF (sent documents never change when the cantiere is edited).
// - Quotes written before 0016 have no siteId: they match the cantiere created by the backfill when
//   the address and town are the same (same rule as the SQL key, see 0016_work_sites.sql).
import type { Cantiere, Quote, WorkSite } from '../../types.ts';
import { addressLine } from './workSite.ts';

export type CantiereDraft = Pick<Cantiere, 'name' | 'address'> & Partial<Pick<Cantiere, 'zip' | 'city' | 'province' | 'notes' | 'status'>>;

export const SITE_NAME_MAX = 120;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Same normalisation as the 0016 backfill: letters and digits of «indirizzo|comune», lower case. */
export function siteKey(parts: { address?: string; city?: string } | null | undefined): string {
  if (!parts) return '';
  return `${parts.address ?? ''}|${parts.city ?? ''}`.replace(/[^\p{L}\p{N}|]+/gu, '').toLowerCase();
}

/** Error to show under the form, or null. */
export function cantiereError(draft: Partial<CantiereDraft>): string | null {
  if (!text(draft.name, SITE_NAME_MAX) && !text(draft.address, 300)) return 'Scrivi un nome o un indirizzo.';
  if ((draft.name ?? '').trim().length > SITE_NAME_MAX) return `Il nome può avere al massimo ${SITE_NAME_MAX} caratteri.`;
  return null;
}

/** Clean record from the form (new or edited). */
export function buildCantiere(draft: CantiereDraft, base: { id?: string; clientId: string; now?: Date; previous?: Cantiere }): Cantiere {
  const stamp = (base.now ?? new Date()).toISOString();
  const optional = (key: 'zip' | 'city' | 'province' | 'notes', max: number) => {
    const value = key === 'notes' ? (draft.notes ?? '').trim().slice(0, max) : text(draft[key], max);
    return value ? { [key]: key === 'province' ? value.toUpperCase() : value } : {};
  };
  return {
    id: base.previous?.id ?? base.id ?? crypto.randomUUID(),
    clientId: base.previous?.clientId ?? base.clientId,
    name: text(draft.name, SITE_NAME_MAX),
    address: text(draft.address, 300),
    ...optional('zip', 20), ...optional('city', 120), ...optional('province', 10), ...optional('notes', 4000),
    status: draft.status ?? base.previous?.status ?? 'active',
    createdAt: base.previous?.createdAt ?? stamp,
    updatedAt: stamp,
  };
}

/** «Casa al mare», else the address, else «Cantiere». */
export const siteTitle = (site: Pick<Cantiere, 'name' | 'address' | 'zip' | 'city' | 'province'>) =>
  site.name || addressLine(site) || 'Cantiere';

/** True when the quote belongs to the cantiere (explicit link, or same address before 0016). */
export function quoteInSite(quote: Pick<Quote, 'workSite'>, site: Cantiere): boolean {
  const ws = quote.workSite as WorkSite | undefined;
  if (!ws || typeof ws !== 'object') return false;
  if (ws.siteId) return ws.siteId === site.id;
  if (ws.sameAsClient) return false;
  const key = siteKey(ws);
  return key.length > 1 && key === siteKey(site);
}

export function quotesOfSite<Q extends Pick<Quote, 'workSite'>>(quotes: readonly Q[], site: Cantiere): Q[] {
  return quotes.filter(quote => quoteInSite(quote, site));
}

/** The cantiere a quote belongs to, among the customer's ones (first explicit link, else address). */
export function siteOfQuote(quote: Pick<Quote, 'workSite'>, sites: readonly Cantiere[]): Cantiere | null {
  return sites.find(site => quoteInSite(quote, site)) ?? null;
}

/**
 * Link a quote to a cantiere: the address is copied as the document's snapshot, the practical notes of
 * the quote stay. `null` removes the link and keeps the address typed in the quote.
 */
export function linkQuoteToSite(quote: Quote, site: Cantiere | null): Quote {
  const current = quote.workSite;
  if (!site) {
    if (!current?.siteId) return quote;
    const { siteId: _drop, ...rest } = current;
    return { ...quote, workSite: rest };
  }
  const { sameAsClient: _same, ...keep } = current ?? { address: '' };
  const workSite: WorkSite = {
    ...keep, siteId: site.id, address: site.address,
    ...(site.zip ? { zip: site.zip } : {}), ...(site.city ? { city: site.city } : {}), ...(site.province ? { province: site.province } : {}),
  };
  if (!site.zip) delete workSite.zip;
  if (!site.city) delete workSite.city;
  if (!site.province) delete workSite.province;
  return { ...quote, workSite };
}

/** Active ones first, then by title. */
export function sortSites(sites: readonly Cantiere[]): Cantiere[] {
  return [...sites].sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1)
    || siteTitle(a).localeCompare(siteTitle(b), 'it'));
}
