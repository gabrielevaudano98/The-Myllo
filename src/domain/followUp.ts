// «Ricordami di richiamare» (#64 ridotta). Pure: no storage, no network.
// Every date is an Italian calendar day (YYYY-MM-DD, Europe/Rome) and arithmetic is on calendar
// days, so the change of hour in March and October cannot move a reminder by a day.
import { addDays, isIsoDate, romeDate } from './quoteLifecycle.ts';

export const EXPIRING_WITHIN_DAYS = 3;

export type SnoozeUntil = 'tomorrow' | '3d' | (string & {});

/** The day «tra N giorni» from now, in Italy. */
export const followUpIn = (days: number, now: Date | number = Date.now()): string => addDays(romeDate(now), days);

/** «Rimanda» counts from today, not from the old date; a picked date must not be in the past. */
export function snoozeDate(until: SnoozeUntil, now: Date | number = Date.now()): string | null {
  if (until === 'tomorrow') return followUpIn(1, now);
  if (until === '3d') return followUpIn(3, now);
  return isIsoDate(until) && until >= romeDate(now) ? until : null;
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const isDue = (on: string | null | undefined, now: Date | number = Date.now()): boolean =>
  isIsoDate(on) && on <= romeDate(now);
export const isOverdue = (on: string | null | undefined, now: Date | number = Date.now()): boolean =>
  isIsoDate(on) && on < romeDate(now);

export function expiryLabel(validUntil: string, now: Date | number = Date.now()): string {
  const days = daysBetween(romeDate(now), validUntil);
  return days <= 0 ? 'Scade oggi' : days === 1 ? 'Scade domani' : `Scade tra ${days} giorni`;
}

// ---- Optional calendar file: no calendar provider, just an .ics the phone opens ----

const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** RFC 5545 line folding: at most 75 octets per line, never splitting a character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) { out += '\r\n '; size = 1; }
    out += char;
    size += bytes;
  }
  return out;
}

/** All-day event (no clock, no time zone to get wrong) for one follow-up. */
export function followUpIcs(input: { quoteId: string; on: string; clientName: string; subject?: string }, now: Date | number = Date.now()): string {
  if (!isIsoDate(input.on)) throw new RangeError('Invalid date');
  const day = (date: string) => date.replace(/-/g, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Myllo//Promemoria//IT', 'BEGIN:VEVENT',
    `UID:followup-${input.quoteId}-${day(input.on)}@myllo`,
    `DTSTAMP:${new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
    `DTSTART;VALUE=DATE:${day(input.on)}`,
    `DTEND;VALUE=DATE:${day(addDays(input.on, 1))}`,
    `SUMMARY:${icsText(`Richiama ${input.clientName}`)}`,
    ...(input.subject ? [`DESCRIPTION:${icsText(`Preventivo: ${input.subject}`)}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
