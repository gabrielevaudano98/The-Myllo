// Commercial state of a quote (#52, ADR 0012 §3–4). Pure: no storage, no network.
//
// - Four stored states: draft, sent, accepted, rejected. «Archiviato» is an attribute
//   (archivedAt, «Togli dalla lista»), «Scaduto» is computed and never stored.
// - The state describes the LAST SENT revision. Editing a sent quote does not bring it back
//   to draft: the working copy only gets the derived «modifiche non inviate» flag.
// - The transition table is identical to public.myllo_quote_transition_allowed in
//   database/migrations/0005_revisions_status.sql; tests/lifecycle.test.mjs compares them.
//   It binds sends and the customer's answer. The people of the impresa can correct the state
//   by hand from any state to any other («Cambia stato», 0020): applyTransition follows them.
// - «Scaduto» = sent and validity date before today in Italy (Europe/Rome), so a quote
//   expires at the end of the Italian day whatever the device time zone, DST included.
import type { QuoteDisplayStatus, QuoteStatus } from '../../types.ts';

export type { QuoteStatus, QuoteDisplayStatus };

export const QUOTE_STATUSES: readonly QuoteStatus[] = Object.freeze(['draft', 'sent', 'accepted', 'rejected']);

/** Allowed stored transitions [from, to]. Keep in the same order as the SQL table. */
export const QUOTE_TRANSITIONS: readonly (readonly [QuoteStatus, QuoteStatus])[] = Object.freeze([
  ['draft', 'sent'],
  ['sent', 'sent'],
  ['sent', 'accepted'],
  ['sent', 'rejected'],
  ['accepted', 'sent'],
  ['rejected', 'sent'],
] as const);

export function canTransition(from: QuoteStatus, to: QuoteStatus): boolean {
  return QUOTE_TRANSITIONS.some(([a, b]) => a === from && b === to);
}

export const isQuoteStatus = (value: unknown): value is QuoteStatus =>
  typeof value === 'string' && (QUOTE_STATUSES as readonly string[]).includes(value);

export type RejectReason = 'price' | 'timing' | 'competitor' | 'postponed' | 'other';
export const REJECT_REASONS: readonly { id: RejectReason; label: string }[] = Object.freeze([
  { id: 'price', label: 'Prezzo' },
  { id: 'timing', label: 'Tempi' },
  { id: 'competitor', label: 'Ha scelto un altro' },
  { id: 'postponed', label: 'Rimandato' },
  { id: 'other', label: 'Altro' },
]);
export const isRejectReason = (value: unknown): value is RejectReason => REJECT_REASONS.some(reason => reason.id === value);

/** Actions a user can take on the state (outbox `transitionQuote`). */
export type StatusAction = 'accept' | 'reject' | 'send' | 'draft';
export type TransitionAction = StatusAction | 'archive' | 'unarchive';
export const TRANSITION_ACTIONS: readonly TransitionAction[] = Object.freeze(['accept', 'reject', 'send', 'draft', 'archive', 'unarchive']);
/** The state each action leads to. */
export const ACTION_TARGET: Readonly<Record<StatusAction, QuoteStatus>> = Object.freeze({ accept: 'accepted', reject: 'rejected', send: 'sent', draft: 'draft' });

export const TIME_ZONE = 'Europe/Rome';
const romeDay = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day in Italy (YYYY-MM-DD) of an instant. */
export function romeDate(at: Date | number | string = new Date()): string {
  const instant = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(instant.getTime())) throw new RangeError('Invalid instant');
  return romeDay.format(instant);
}

export const isIsoDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
};

/** YYYY-MM-DD plus whole calendar days (no clock involved, so no DST effect). */
export function addDays(date: string, days: number): string {
  if (!isIsoDate(date) || !Number.isSafeInteger(days)) throw new RangeError('Invalid date or days');
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const DEFAULT_VALIDITY_DAYS = 30;

/** Last valid day of an offer sent at `sentAt` with `validityDays` (#59; default 30). */
export function validUntilFrom(sentAt: Date | number | string, validityDays: number = DEFAULT_VALIDITY_DAYS): string {
  const days = Number.isSafeInteger(validityDays) && validityDays >= 0 && validityDays <= 3650 ? validityDays : DEFAULT_VALIDITY_DAYS;
  return addDays(romeDate(sentAt), days);
}

/** Same predicate as public.myllo_quote_is_expired. */
export function isExpired(status: QuoteStatus, validUntil: string | null | undefined, now: Date | number = Date.now()): boolean {
  return status === 'sent' && isIsoDate(validUntil) && validUntil < romeDate(now);
}

export function displayStatus(status: QuoteStatus, validUntil: string | null | undefined, now: Date | number = Date.now()): QuoteDisplayStatus {
  return isExpired(status, validUntil, now) ? 'expired' : status;
}

/** View of the state for the `quote-status` slot (docs/UI-SLOTS-004.md). */
export interface QuoteStatusView {
  status: QuoteStatus;
  /** Computed (Europe/Rome): status === 'sent' and validity passed. */
  expired: boolean;
  /** ISO instant of the last send, if sent. */
  sentAt?: string;
  /** YYYY-MM-DD, end of the Italian day. */
  validUntil?: string;
  lastSentRevisionNo?: number;
  /** The working copy differs from the last sent revision. */
  unsentChanges: boolean;
  /** «Togli dalla lista». */
  archived: boolean;
  /** Accepted or rejected by the customer from the link. */
  byClient?: boolean;
}

/** Stored state as read from quote_status (or staged locally). Absent row = draft. */
export interface QuoteStatusRecord {
  quoteId: string;
  status: QuoteStatus;
  validUntil?: string | null;
  statusChangedAt?: string | null;
  statusBy?: string | null;
  rejectReason?: RejectReason | null;
  lastSentRevisionId?: string | null;
  lastSentRevisionNo?: number | null;
  lastSentAt?: string | null;
  archivedAt?: string | null;
}

export function statusView(record: QuoteStatusRecord | null | undefined, options: { unsentChanges?: boolean; now?: Date | number } = {}): QuoteStatusView {
  const status = record && isQuoteStatus(record.status) ? record.status : 'draft';
  const validUntil = isIsoDate(record?.validUntil) ? record!.validUntil! : undefined;
  return {
    status,
    expired: isExpired(status, validUntil, options.now),
    ...(record?.lastSentAt ? { sentAt: record.lastSentAt } : {}),
    ...(validUntil ? { validUntil } : {}),
    ...(record?.lastSentRevisionNo ? { lastSentRevisionNo: record.lastSentRevisionNo } : {}),
    // A draft has nothing sent to differ from.
    unsentChanges: status !== 'draft' && !!options.unsentChanges,
    archived: !!record?.archivedAt,
    ...((status === 'accepted' || status === 'rejected') && record?.statusBy === 'client' ? { byClient: true } : {}),
  };
}

/** Optimistic local result of an action, mirroring public.myllo_apply_transition. null = not allowed. */
export function applyTransition(record: QuoteStatusRecord, action: TransitionAction, options: { actor?: string; reason?: RejectReason; at?: string } = {}): QuoteStatusRecord | null {
  const at = options.at ?? new Date().toISOString();
  if (action === 'archive' || action === 'unarchive') {
    return { ...record, archivedAt: action === 'archive' ? (record.archivedAt ?? at) : null };
  }
  const target = ACTION_TARGET[action];
  if (record.status === target) return record;
  if (options.reason !== undefined && (action !== 'reject' || !isRejectReason(options.reason))) return null;
  return { ...record, status: target, statusChangedAt: at, statusBy: options.actor ?? record.statusBy ?? null, rejectReason: action === 'reject' ? options.reason ?? null : null,
    // By hand there is no revision: «Inviato» counts from now, unless something was really sent before.
    ...(action === 'send' ? { lastSentAt: record.lastSentAt ?? at } : {}),
    ...(action === 'draft' && !record.lastSentRevisionId ? { lastSentAt: null } : {}) };
}

type ChipAction = 'accept' | 'reject' | 'send' | 'draft' | 'renew' | 'archive' | 'unarchive';
/** Actions to offer in the chip menu for a view: every other state, always (no actions while a change is in flight is the caller's job). */
export function availableActions(view: QuoteStatusView): ChipAction[] {
  return [
    ...(['accept', 'reject', 'send', 'draft'] as const).filter(action => ACTION_TARGET[action] !== view.status),
    ...(view.expired ? ['renew' as const] : []),
    view.archived ? 'unarchive' : 'archive',
  ];
}

const shortDate = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', timeZone: TIME_ZONE });
const shortDateYear = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE });

/** «15 gen» (with the year when it is not the current Italian year). */
export function formatDay(date: string, now: Date | number = Date.now()): string {
  const instant = new Date(`${date}T12:00:00Z`);
  const sameYear = date.slice(0, 4) === romeDate(now).slice(0, 4);
  return (sameYear ? shortDate : shortDateYear).format(instant).replace('.', '');
}

/** «oggi», «ieri», «5 giorni fa» by Italian calendar days. */
export function daysAgo(at: string, now: Date | number = Date.now()): string {
  const days = Math.round((Date.parse(`${romeDate(now)}T00:00:00Z`) - Date.parse(`${romeDate(at)}T00:00:00Z`)) / 86_400_000);
  if (days <= 0) return 'oggi';
  if (days === 1) return 'ieri';
  return `${days} giorni fa`;
}

/** Chip text: «Bozza», «Inviato · 5 giorni fa», «Accettato dal cliente», «Scaduto il 15 gen»… */
export function statusLabel(view: QuoteStatusView, now: Date | number = Date.now()): string {
  if (view.expired && view.validUntil) return `Scaduto il ${formatDay(view.validUntil, now)}`;
  switch (view.status) {
    case 'draft': return 'Bozza';
    case 'sent': return view.sentAt ? `Inviato · ${daysAgo(view.sentAt, now)}` : 'Inviato';
    case 'accepted': return view.byClient ? 'Accettato dal cliente' : 'Accettato';
    case 'rejected': return view.byClient ? 'Rifiutato dal cliente' : 'Rifiutato';
  }
}

/** The state in one word, for narrow rows. */
export function statusWord(view: QuoteStatusView): string {
  if (view.expired) return 'Scaduto';
  return ({ draft: 'Bozza', sent: 'Inviato', accepted: 'Accettato', rejected: 'Rifiutato' } as const)[view.status];
}

/** Semantic tone for the chip: never the only carrier of meaning (the label always says it). */
export function statusTone(view: QuoteStatusView): 'neutral' | 'primary' | 'success' | 'attention' {
  if (view.expired) return 'attention';
  return ({ draft: 'neutral', sent: 'primary', accepted: 'success', rejected: 'attention' } as const)[view.status];
}
