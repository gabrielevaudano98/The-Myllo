import { QuoteType, type Client } from '../../types.ts';
import { customerMatches } from './customer.ts';
import { matchKey } from './quote.ts';
import { quoteDay } from './quoteArchive.ts';

/** Rules of the «Nuovo preventivo» sheet: type wording, suggested title and client suggestions. */
export const NEW_QUOTE_TYPES = [
  { type: QuoteType.INTERNI, label: 'Interni', line: 'Stanza per stanza, con le misure' },
  { type: QuoteType.ESTERNI, label: 'Esterni', line: 'Facciate a metro quadro' },
  { type: QuoteType.GENERICA, label: 'Altri lavori', line: 'Lavorazioni libere: a corpo, a ore, a m²' },
] as const;

export const DEFAULT_SUBJECT: Record<QuoteType, string> = {
  [QuoteType.INTERNI]: 'Tinteggiatura interni',
  [QuoteType.ESTERNI]: 'Tinteggiatura facciata',
  [QuoteType.GENERICA]: 'Lavori di finitura',
};

export const SUBJECT_MAX = 55;
export const RECENT_CLIENTS = 5;
export const MAX_MATCHES = 20;

const lastActivity = (c: Client) => Math.max(Date.parse(c.info.createdAt || '') || 0, ...c.quotes.map(quoteDay));
const sameName = (value: string) => matchKey(value).replace(/\s+/g, ' ').trim();

/**
 * What the client field proposes: the most recent clients while it is empty, otherwise the matches,
 * a client with exactly that name first. `more` counts the matches left out of the list.
 */
export function suggestClients(clients: readonly Client[], query: string): { matches: Client[]; more: number } {
  const ordered = [...clients].sort((a, b) => lastActivity(b) - lastActivity(a) || a.info.name.localeCompare(b.info.name, 'it'));
  if (!query.trim()) return { matches: ordered.slice(0, RECENT_CLIENTS), more: 0 };
  const name = sameName(query);
  const term = query.trim().replace(/\s+/g, ' ');
  const found = ordered.filter(c => customerMatches(c.info, term))
    .sort((a, b) => Number(sameName(b.info.name) === name) - Number(sameName(a.info.name) === name));
  return { matches: found.slice(0, MAX_MATCHES), more: Math.max(0, found.length - MAX_MATCHES) };
}
