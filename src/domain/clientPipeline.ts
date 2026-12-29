// Mini CRM: where each client stands, from the quotes on the device and their commercial state.
// Pure: no storage, no network, no new data. Days are Italian calendar days, as in followUp.ts.
import type { Client, Quote } from '../../types';
import { amountOf, type Amount, type CommercialRecord } from './commercialStats.ts';
import { daysBetween } from './followUp.ts';
import { daysAgo, formatDay, isExpired, isIsoDate, REJECT_REASONS, romeDate } from './quoteLifecycle.ts';
import { compareQuotesNewest } from './quote.ts';

/** In order of urgency: a client is described by the most urgent of its quotes. */
export const CLIENT_STATES = ['call', 'waiting', 'draft', 'accepted', 'rejected', 'none'] as const;
export type ClientState = typeof CLIENT_STATES[number];

export const STATE_LABELS: Record<ClientState, string> = {
  call: 'Da richiamare', waiting: 'In attesa di risposta', draft: 'Da inviare',
  accepted: 'Accettato', rejected: 'Rifiutato', none: 'Nessun preventivo',
};

/** The chips of the client list, in order. */
export const CLIENT_FILTERS = ['all', 'call', 'waiting', 'draft', 'accepted'] as const;
export type ClientFilter = typeof CLIENT_FILTERS[number];
export const FILTER_LABELS: Record<ClientFilter, string> = {
  all: 'Tutti', call: 'Da richiamare', waiting: 'In attesa', draft: 'Da inviare', accepted: 'Accettati',
};
export const isClientFilter = (value: unknown): value is ClientFilter => CLIENT_FILTERS.includes(value as ClientFilter);

export interface PipelineData {
  records: ReadonlyMap<string, CommercialRecord>;
  /** No server snapshot: a quote without a record is unknown, not a draft. */
  partial?: boolean;
}

export interface ClientSituation {
  state: ClientState;
  /** The next step, or the fact that dates the state, in words. */
  next: string;
  /** The quote the situation is about. */
  quote: Quote | null;
  record: CommercialRecord | null;
  amount: Amount | null;
}

interface Candidate { state: ClientState; quote: Quote; record: CommercialRecord }

const rank = (state: ClientState) => CLIENT_STATES.indexOf(state);

function candidate(quote: Quote, data: PipelineData, today: string): Candidate | null {
  const stored = data.records.get(quote.id);
  if (!stored && data.partial) return null;
  const record: CommercialRecord = stored ?? { quoteId: quote.id, status: 'draft' };
  // «Nascondi dall’elenco»: nothing left to follow, but an outcome stays a fact.
  if (record.archivedAt && (record.status === 'draft' || record.status === 'sent')) return null;
  const state: ClientState = record.status === 'sent'
    ? (isIsoDate(record.followUpOn) && record.followUpOn <= today ? 'call' : 'waiting')
    : record.status;
  return { state, quote, record };
}

/** Within one state, the quote to act on first. */
function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.state !== b.state) return rank(a.state) - rank(b.state);
  const by = (x: string | null | undefined, y: string | null | undefined) => (x ?? '').localeCompare(y ?? '');
  const own = a.state === 'call' ? by(a.record.followUpOn, b.record.followUpOn)
    : a.state === 'waiting' ? by(a.record.lastSentAt, b.record.lastSentAt)
      : a.state === 'accepted' || a.state === 'rejected' ? by(b.record.statusChangedAt, a.record.statusChangedAt)
        : 0;
  return own || compareQuotesNewest(a.quote, b.quote);
}

function nextStep({ state, record }: Candidate, today: string, now: Date | number): string {
  const changed = record.statusChangedAt && !Number.isNaN(Date.parse(record.statusChangedAt)) ? formatDay(romeDate(record.statusChangedAt), now) : null;
  switch (state) {
    case 'call': {
      const late = daysBetween(record.followUpOn!, today);
      return late <= 0 ? 'Richiama oggi' : `Richiamo in ritardo di ${late === 1 ? '1 giorno' : `${late} giorni`}`;
    }
    case 'waiting': {
      if (isExpired(record.status, record.validUntil, now)) return `Scaduto il ${formatDay(record.validUntil!, now)}`;
      if (isIsoDate(record.followUpOn)) return `Richiama il ${formatDay(record.followUpOn, now)}`;
      return record.lastSentAt && !Number.isNaN(Date.parse(record.lastSentAt)) ? `Inviato ${daysAgo(record.lastSentAt, now)}` : 'Inviato';
    }
    case 'draft': return 'Bozza da completare';
    case 'accepted': return record.statusBy === 'client' ? (changed ? `Dal cliente il ${changed}` : 'Dal cliente') : changed ? `Il ${changed}` : '';
    case 'rejected': {
      const reason = REJECT_REASONS.find(item => item.id === record.rejectReason);
      return reason ? `Motivo: ${reason.label.toLocaleLowerCase('it-IT')}` : changed ? `Il ${changed}` : '';
    }
    default: return '';
  }
}

/** State and next step as one sentence: «Richiama oggi», «Accettato il 5 dic», «Rifiutato: prezzo». */
export function situationText({ state, next }: Pick<ClientSituation, 'state' | 'next'>): string {
  const label = STATE_LABELS[state];
  if (state !== 'accepted' && state !== 'rejected') return next || label;
  if (!next) return label;
  return next.startsWith('Motivo: ') ? `${label}: ${next.slice(8)}` : `${label} ${next.charAt(0).toLowerCase()}${next.slice(1)}`;
}

/** null = the state cannot be known (no commercial data for any of the client's quotes). */
export function clientSituation(client: Pick<Client, 'quotes' | 'unreadableQuotes'>, data: PipelineData | null, now: Date | number = Date.now(), today = romeDate(now)): ClientSituation | null {
  if (!data) return null;
  if (!client.quotes.length) {
    return client.unreadableQuotes?.length ? null : { state: 'none', next: '', quote: null, record: null, amount: null };
  }
  let best: Candidate | null = null;
  for (const quote of client.quotes) {
    const found = candidate(quote, data, today);
    if (found && (!best || compareCandidates(found, best) < 0)) best = found;
  }
  if (!best) return null;
  return { state: best.state, next: nextStep(best, today, now), quote: best.quote, record: best.record, amount: amountOf(best.quote, best.record) };
}

export function clientSituations(clients: readonly Client[], data: PipelineData | null, now: Date | number = Date.now()): Map<string, ClientSituation> {
  const map = new Map<string, ClientSituation>();
  if (!data) return map;
  const today = romeDate(now);
  for (const client of clients) {
    const situation = clientSituation(client, data, now, today);
    if (situation) map.set(client.info.id, situation);
  }
  return map;
}

export function filterByState<C extends { info: { id: string } }>(clients: readonly C[], situations: ReadonlyMap<string, ClientSituation>, filter: ClientFilter): C[] {
  return filter === 'all' ? [...clients] : clients.filter(client => situations.get(client.info.id)?.state === filter);
}

export function countByFilter(clients: readonly { info: { id: string } }[], situations: ReadonlyMap<string, ClientSituation>): Record<ClientFilter, number> {
  const counts: Record<ClientFilter, number> = { all: clients.length, call: 0, waiting: 0, draft: 0, accepted: 0 };
  for (const client of clients) {
    const state = situations.get(client.info.id)?.state;
    if (state && isClientFilter(state)) counts[state] += 1;
  }
  return counts;
}

/** «Da seguire prima»: urgency, then the longest waiting; ties keep the incoming order. */
export function sortByFollow<C extends { info: { id: string } }>(clients: readonly C[], situations: ReadonlyMap<string, ClientSituation>): C[] {
  const key = (client: C): [number, string] => {
    const s = situations.get(client.info.id);
    if (!s) return [CLIENT_STATES.length, ''];
    const day = s.state === 'call' ? s.record?.followUpOn : s.state === 'waiting' ? s.record?.lastSentAt : null;
    return [rank(s.state), day ?? ''];
  };
  return clients.map(client => ({ client, k: key(client) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1].localeCompare(b.k[1]))
    .map(item => item.client);
}
