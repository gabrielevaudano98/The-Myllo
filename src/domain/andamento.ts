// Pagina «Andamento» (#66 C2). Pure, built from the commercial records already on the device
// (commercialQuotes). Definitions, shown on the page:
// - Period: the current month, quarter or year, Italian calendar (Europe/Rome).
// - Base: quotes whose last send falls in the period (a resend moves the quote to the new date).
// - Conversion: of those, how many are accepted now (accepted ÷ sent). Not revenue.
// - Amounts: those of the last sent revision, one sum per VAT basis (never added together).
import { sumByBasis, type Amount, type CommercialQuote } from './commercialStats.ts';
import { isExpired, romeDate } from './quoteLifecycle.ts';

export type Period = 'month' | 'quarter' | 'year';
export type StateFilter = 'all' | 'waiting' | 'accepted' | 'rejected' | 'expired';

export const PERIOD_LABELS: Record<Period, string> = { month: 'Mese', quarter: 'Trimestre', year: 'Anno' };
export const STATE_LABELS: Record<StateFilter, string> = { all: 'Tutti', waiting: 'In attesa', accepted: 'Accettati', rejected: 'Rifiutati', expired: 'Scaduti' };
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

export interface PeriodRange { from: string; to: string; label: string }

/** First and last day (YYYY-MM-DD, inclusive) of the period containing `now`, `offset` periods back. */
export function periodRange(period: Period, now: Date | number = Date.now(), offset = 0): PeriodRange {
  const [y, m] = romeDate(now).split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const last = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (period === 'year') {
    const year = y - offset;
    return { from: `${year}-01-01`, to: `${year}-12-31`, label: String(year) };
  }
  const size = period === 'quarter' ? 3 : 1;
  const startIndex = (period === 'quarter' ? Math.floor((m - 1) / 3) * 3 : m - 1) - offset * size;
  const year = y + Math.floor(startIndex / 12);
  const start = ((startIndex % 12) + 12) % 12;
  const end = start + size;
  const label = period === 'quarter' ? `${Math.floor(start / 3) + 1}° trimestre ${year}` : `${MONTHS[start]} ${year}`;
  return { from: `${year}-${pad(start + 1)}-01`, to: `${year}-${pad(end)}-${pad(last(year, end))}`, label };
}

export function stateOf(quote: CommercialQuote, now: Date | number = Date.now()): Exclude<StateFilter, 'all'> {
  const { status, validUntil } = quote.record;
  if (status === 'accepted') return 'accepted';
  if (status === 'rejected') return 'rejected';
  return isExpired(status, validUntil, now) ? 'expired' : 'waiting';
}

export interface Andamento {
  range: PeriodRange;
  sent: { count: number; amounts: Amount[] | null };
  accepted: { count: number; amounts: Amount[] | null };
  rejected: number;
  waiting: number;
  /** Whole percent, null when nothing was sent (never «0%» for an empty period). */
  conversionPct: number | null;
  /** Drill-down: the quotes of the period with the chosen state, newest send first. */
  list: (CommercialQuote & { state: Exclude<StateFilter, 'all'> })[];
}

export function andamento(quotes: readonly CommercialQuote[], options: { period: Period; state?: StateFilter; offset?: number }, now: Date | number = Date.now()): Andamento {
  const range = periodRange(options.period, now, options.offset ?? 0);
  const inPeriod = quotes.filter(q => {
    const day = q.record.lastSentAt ? romeDate(q.record.lastSentAt) : null;
    return !!day && day >= range.from && day <= range.to;
  }).map(q => ({ ...q, state: stateOf(q, now) }));
  const accepted = inPeriod.filter(q => q.state === 'accepted');
  const filter = options.state ?? 'all';
  return {
    range,
    sent: { count: inPeriod.length, amounts: sumByBasis(inPeriod) },
    accepted: { count: accepted.length, amounts: sumByBasis(accepted) },
    rejected: inPeriod.filter(q => q.state === 'rejected').length,
    waiting: inPeriod.filter(q => q.state === 'waiting' || q.state === 'expired').length,
    conversionPct: inPeriod.length ? Math.round((accepted.length / inPeriod.length) * 100) : null,
    list: inPeriod.filter(q => filter === 'all' || q.state === filter)
      .sort((a, b) => (b.record.lastSentAt ?? '').localeCompare(a.record.lastSentAt ?? '')),
  };
}
