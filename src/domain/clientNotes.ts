// Notes about a customer (migration 0017): one free page made of lines, each a row on the server.
// Pure: no storage, no network. Days are Italian calendar days.
import type { ClientNote, ClientNoteKind } from '../../types.ts';
import { daysBetween } from './followUp.ts';
import { formatDay, isIsoDate, romeDate } from './quoteLifecycle.ts';

export const NOTE_MAX = 2000;
export const NOTE_KINDS: readonly ClientNoteKind[] = ['text', 'heading', 'bullet', 'task'];
export const NOTE_KIND_LABELS: Record<ClientNoteKind, string> = { text: 'Testo', heading: 'Titolo', bullet: 'Elenco', task: 'Attività' };
export const isNoteKind = (value: unknown): value is ClientNoteKind => NOTE_KINDS.includes(value as ClientNoteKind);

/** Room left between two lines, so that writing in the middle changes no other line. */
const STEP = 1024;
const SMALLEST = 1e-6;

export interface NoteLine { kind: ClientNoteKind; text: string; done?: boolean }

export const sortNotes = (notes: readonly ClientNote[]): ClientNote[] =>
  [...notes].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export function newNote(line: NoteLine & { dueOn?: string }, base: { clientId: string; position: number; id?: string; now?: Date }): ClientNote {
  const stamp = (base.now ?? new Date()).toISOString();
  const task = line.kind === 'task';
  return {
    id: base.id ?? crypto.randomUUID(), clientId: base.clientId, kind: line.kind, text: line.text.slice(0, NOTE_MAX), position: base.position,
    ...(task && isIsoDate(line.dueOn) ? { dueOn: line.dueOn } : {}), ...(task && line.done ? { doneAt: stamp } : {}),
    createdAt: stamp, updatedAt: stamp,
  };
}

/** A changed line. Deadline and tick belong to tasks only: any other kind drops them. */
export function changeNote(note: ClientNote, change: { text?: string; kind?: ClientNoteKind; dueOn?: string | null; done?: boolean; position?: number }, now: Date = new Date()): ClientNote {
  const { dueOn, doneAt, ...rest } = note;
  const kind = change.kind ?? note.kind;
  const due = change.dueOn === undefined ? dueOn : change.dueOn;
  const ticked = change.done === undefined ? doneAt : change.done ? now.toISOString() : undefined;
  return {
    ...rest, kind, text: (change.text ?? note.text).slice(0, NOTE_MAX), position: change.position ?? note.position,
    ...(kind === 'task' && isIsoDate(due) ? { dueOn: due } : {}), ...(kind === 'task' && ticked ? { doneAt: ticked } : {}),
    updatedAt: now.toISOString(),
  };
}

/** Signs people already type at the start of a line: «# » title, «- » list, «[] » task. */
export function readLine(text: string, otherwise: ClientNoteKind = 'text'): NoteLine {
  const task = /^\s*(?:[-*]\s+)?\[( ?|[xX])\]\s+/.exec(text);
  if (task) return { kind: 'task', text: text.slice(task[0].length), ...(/x/i.test(task[1]) ? { done: true } : {}) };
  const heading = /^#{1,3}\s+/.exec(text);
  if (heading) return { kind: 'heading', text: text.slice(heading[0].length) };
  const bullet = /^\s*[-*•]\s+/.exec(text);
  if (bullet) return { kind: 'bullet', text: text.slice(bullet[0].length) };
  return { kind: otherwise, text };
}

/** After Enter a list goes on; after a title or a paragraph there is plain text. */
export const kindAfter = (kind: ClientNoteKind): ClientNoteKind => kind === 'bullet' || kind === 'task' ? kind : 'text';

/**
 * New lines after `afterId` (null = at the end). Returns the new ones, and `moved`: the existing lines whose
 * place had to change because no room was left between two of them.
 */
export function insertLines(page: readonly ClientNote[], afterId: string | null, lines: readonly NoteLine[], clientId: string, now?: Date): { added: ClientNote[]; moved: ClientNote[] } {
  const at = afterId === null ? page.length - 1 : page.findIndex(note => note.id === afterId);
  const from = page[at]?.position ?? 0;
  const next = page[at + 1];
  // Close to the line above: most writing goes downwards, and the room below lasts longer.
  const gap = next ? (next.position - from) / (lines.length + 15) : STEP;
  const added = lines.map((line, index) => newNote(line, { clientId, position: from + gap * (index + 1), now }));
  if (!next || gap > SMALLEST) return { added, moved: [] };
  const all = [...page.slice(0, at + 1), ...added, ...page.slice(at + 1)].map((note, index) => ({ ...note, position: (index + 1) * STEP }));
  const fresh = new Set(added.map(note => note.id));
  return { added: all.filter(note => fresh.has(note.id)), moved: all.filter(note => !fresh.has(note.id)) };
}

/** The two lines that swap places, or none at the ends of the page. */
export function moveNote(page: readonly ClientNote[], id: string, direction: -1 | 1, now?: Date): ClientNote[] {
  const at = page.findIndex(note => note.id === id);
  const [note, other] = [page[at], page[at + direction]];
  if (!note || !other) return [];
  // Two devices can give the same place to two lines: then a swap would change nothing.
  const [mine, theirs] = note.position === other.position ? [other.position + direction * SMALLEST, other.position] : [other.position, note.position];
  return [changeNote(note, { position: mine }, now), changeNote(other, { position: theirs }, now)];
}

export type DueTone = 'late' | 'today' | 'later';
export function dueLabel(dueOn: string, now: Date | number = Date.now()): { text: string; tone: DueTone } {
  const days = daysBetween(romeDate(now), dueOn);
  if (days < 0) return { text: days === -1 ? 'Scaduta ieri' : `Scaduta da ${-days} giorni`, tone: 'late' };
  if (days === 0) return { text: 'Entro oggi', tone: 'today' };
  return { text: days === 1 ? 'Entro domani' : `Entro il ${formatDay(dueOn, now)}`, tone: 'later' };
}
