// Notes about a customer (migration 0017). Pure: no storage, no network. Days are Italian calendar days.
import type { ClientNote } from '../../types.ts';
import { daysBetween } from './followUp.ts';
import { formatDay, isIsoDate, romeDate } from './quoteLifecycle.ts';

export const NOTE_MAX = 2000;
export interface NoteDraft { text: string; dueOn?: string | null }

/** Error to show under the field, or null. */
export function noteError(draft: NoteDraft): string | null {
  const text = draft.text.trim();
  if (!text) return 'Scrivi la nota.';
  if (text.length > NOTE_MAX) return `La nota può avere al massimo ${NOTE_MAX} caratteri.`;
  return null;
}

export function buildNote(draft: NoteDraft, base: { clientId: string; id?: string; previous?: ClientNote; now?: Date }): ClientNote {
  const stamp = (base.now ?? new Date()).toISOString();
  const { previous } = base;
  return {
    id: previous?.id ?? base.id ?? crypto.randomUUID(),
    clientId: previous?.clientId ?? base.clientId,
    text: draft.text.trim().slice(0, NOTE_MAX),
    ...(isIsoDate(draft.dueOn) ? { dueOn: draft.dueOn } : {}),
    ...(previous?.doneAt ? { doneAt: previous.doneAt } : {}),
    createdAt: previous?.createdAt ?? stamp,
    updatedAt: stamp,
  };
}

export function markNote(note: ClientNote, done: boolean, now: Date = new Date()): ClientNote {
  const { doneAt: _was, ...rest } = note;
  return { ...rest, ...(done ? { doneAt: now.toISOString() } : {}), updatedAt: now.toISOString() };
}

/** To do: the nearest deadline first, then the ones without, newest first. Done: the last ticked first. */
export function splitNotes(notes: readonly ClientNote[]): { open: ClientNote[]; done: ClientNote[] } {
  const newest = (a: ClientNote, b: ClientNote) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
  return {
    open: notes.filter(note => !note.doneAt).sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || newest(a, b)),
    done: notes.filter(note => note.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!) || newest(a, b)),
  };
}

export type DueTone = 'late' | 'today' | 'later';
export function dueLabel(dueOn: string, now: Date | number = Date.now()): { text: string; tone: DueTone } {
  const days = daysBetween(romeDate(now), dueOn);
  if (days < 0) return { text: days === -1 ? 'Scaduta ieri' : `Scaduta da ${-days} giorni`, tone: 'late' };
  if (days === 0) return { text: 'Entro oggi', tone: 'today' };
  return { text: days === 1 ? 'Entro domani' : `Entro il ${formatDay(dueOn, now)}`, tone: 'later' };
}
