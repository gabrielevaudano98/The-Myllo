// Notes about a customer, a cantiere or a quote (migration 0017): one free page each, made of lines, each a row on the server.
// Pure: no storage, no network. Days and times are Italian.
import type { ClientNote, ClientNoteKind, NoteMark, NoteRun } from '../../types.ts';
import { daysBetween } from './followUp.ts';
import { formatDay, isIsoDate, romeDate, TIME_ZONE } from './quoteLifecycle.ts';

export const NOTE_MAX = 2000;
export const NOTE_KINDS: readonly ClientNoteKind[] = ['text', 'heading', 'subheading', 'bullet', 'number', 'task', 'callout'];
export const NOTE_KIND_LABELS: Record<ClientNoteKind, string> = {
  text: 'Testo', heading: 'Titolo', subheading: 'Sottotitolo', bullet: 'Elenco puntato', number: 'Elenco numerato', task: 'Attività', callout: 'In evidenza',
};
export const isNoteKind = (value: unknown): value is ClientNoteKind => NOTE_KINDS.includes(value as ClientNoteKind);
export const NOTE_MARKS: readonly NoteMark[] = ['bold', 'italic', 'underline', 'strike', 'highlight'];

const LINK_MAX = 2000;
const SAFE_LINK = /^(?:https?:\/\/|mailto:|tel:)[^\s]+$/i;

/** What a person types as a link: a site, an email address or a phone number. Null = none of them. */
export function toLink(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > LINK_MAX) return null;
  if (SAFE_LINK.test(text)) return text;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(text)) return `mailto:${text}`;
  if (/^\+?[\d\s./()-]{6,20}$/.test(text)) return `tel:${text.replace(/[^\d+]/g, '')}`;
  return /^[^\s:/]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(text) ? `https://${text}` : null;
}

/** The formatting of `text`, cleaned; undefined when there is none or it does not belong to that text. */
export function cleanRuns(value: unknown, text: string): NoteRun[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const runs: NoteRun[] = [];
  for (const item of value as Partial<NoteRun>[]) {
    if (!item || typeof item.text !== 'string') return undefined;
    if (!item.text) continue;
    const marks = NOTE_MARKS.filter(mark => Array.isArray(item.marks) && item.marks.includes(mark));
    const link = typeof item.link === 'string' && item.link.length <= LINK_MAX && SAFE_LINK.test(item.link) ? item.link : undefined;
    runs.push({ text: item.text, ...(marks.length ? { marks } : {}), ...(link ? { link } : {}) });
  }
  return runs.some(run => run.marks || run.link) && runs.map(run => run.text).join('') === text ? runs : undefined;
}

export const isTime = (value: unknown): value is string => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

/** What a line says, without who wrote it, where it stands and when. */
export interface NoteLine { kind: ClientNoteKind; text: string; runs?: NoteRun[]; dueOn?: string | null; dueTime?: string | null; assignee?: string | null; doneAt?: string | null }

/** Deadline, person and tick belong to tasks only: any other kind drops them. */
function lineOf(line: NoteLine): Pick<ClientNote, 'kind' | 'text' | 'runs' | 'dueOn' | 'dueTime' | 'assignee' | 'doneAt'> {
  const text = line.text.slice(0, NOTE_MAX);
  const runs = cleanRuns(line.runs, text);
  const task = line.kind === 'task';
  const due = task && isIsoDate(line.dueOn);
  return {
    kind: line.kind, text, ...(runs ? { runs } : {}),
    ...(due ? { dueOn: line.dueOn! } : {}), ...(due && isTime(line.dueTime) ? { dueTime: line.dueTime } : {}),
    ...(task && line.assignee ? { assignee: line.assignee } : {}), ...(task && line.doneAt ? { doneAt: line.doneAt } : {}),
  };
}

/** What a page is about: the customer, or one of the cantieri or quotes of that customer. */
export interface NoteSubject { clientId: string; siteId?: string; quoteId?: string }
const subjectOf = ({ clientId, siteId, quoteId }: NoteSubject): NoteSubject => ({ clientId, ...(siteId ? { siteId } : {}), ...(quoteId ? { quoteId } : {}) });
export const subjectKey = ({ clientId, siteId = '', quoteId = '' }: NoteSubject): string => `${clientId}|${siteId}|${quoteId}`;
export const isAbout = (note: ClientNote, subject: NoteSubject): boolean => subjectKey(note) === subjectKey(subject);

/** Where a note was written, when it is not the page of the customer. Null = there. */
export const notePlace = (note: ClientNote, quotes: readonly { id: string; subject?: string }[]): string | null =>
  note.quoteId ? quotes.find(quote => quote.id === note.quoteId)?.subject?.trim() || 'Preventivo' : note.siteId ? 'Cantiere' : null;

/** Notes of customers and quotes that are not in the trash. */
export function reachableNotes(notes: readonly ClientNote[], clients: readonly { info: { id: string }; quotes: readonly { id: string }[] }[]): ClientNote[] {
  const quotes = new Map(clients.map(client => [client.info.id, new Set(client.quotes.map(quote => quote.id))]));
  return notes.filter(note => quotes.has(note.clientId) && (!note.quoteId || quotes.get(note.clientId)!.has(note.quoteId)));
}

export function newNote(line: NoteLine, base: NoteSubject & { position: number; id?: string; now?: Date }): ClientNote {
  const stamp = (base.now ?? new Date()).toISOString();
  return { id: base.id ?? crypto.randomUUID(), ...subjectOf(base), ...lineOf(line), position: base.position, createdAt: stamp, updatedAt: stamp };
}

export interface NoteChange extends Partial<NoteLine> { done?: boolean; position?: number }

export function changeNote(note: ClientNote, change: NoteChange, now: Date = new Date()): ClientNote {
  const { done, position, ...line } = change;
  const stamp = now.toISOString();
  const doneAt = done === undefined ? note.doneAt : done ? note.doneAt ?? stamp : null;
  return {
    id: note.id, ...subjectOf(note), ...lineOf({ ...note, doneAt, ...line }), position: position ?? note.position,
    createdAt: note.createdAt, updatedAt: stamp,
  };
}

/** Everything the two copies say is equal; the time of the change does not count. */
export const sameNote = (a: ClientNote, b: ClientNote): boolean =>
  a.kind === b.kind && a.text === b.text && a.position === b.position && a.dueOn === b.dueOn && a.dueTime === b.dueTime
  && a.assignee === b.assignee && !a.doneAt === !b.doneAt && JSON.stringify(a.runs) === JSON.stringify(b.runs);

export const sortNotes = (notes: readonly ClientNote[]): ClientNote[] =>
  [...notes].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

/** Room left between two lines, so that writing in the middle changes no other line. */
const STEP = 1024;
const SMALLEST = 1e-6;

/** Which of the known places can stay: the longest run that already grows. */
function kept(places: readonly (number | undefined)[]): Set<number> {
  const tails: number[] = [];
  const before: number[] = [];
  places.forEach((place, index) => {
    if (place === undefined) return;
    let at = 0;
    while (at < tails.length && places[tails[at]]! < place) at++;
    before[index] = at ? tails[at - 1] : -1;
    tails[at] = index;
  });
  const result = new Set<number>();
  for (let index = tails.length ? tails[tails.length - 1] : -1; index >= 0; index = before[index]) result.add(index);
  return result;
}

/**
 * Places for lines in the order they are read. Lines already in order keep theirs, so that a change touches as
 * few rows as possible; everything is numbered again only when no room is left between two of them.
 */
export function placeLines(places: readonly (number | undefined)[]): number[] {
  const stay = kept(places);
  if (stay.size === places.length) return places as number[];
  const result: number[] = [];
  for (let start = 0; start < places.length;) {
    if (stay.has(start)) { result.push(places[start]!); start++; continue; }
    let end = start;
    while (end < places.length && !stay.has(end)) end++;
    const count = end - start;
    const above = start ? result[start - 1] : undefined;
    const below = end < places.length ? places[end]! : undefined;
    // Close to the line above: most writing goes downwards, and the room below lasts longer.
    const gap = below === undefined || above === undefined ? STEP : (below - above) / (count + 15);
    if (gap < SMALLEST) return places.map((_, index) => (index + 1) * STEP);
    const from = above ?? (below === undefined ? 0 : below - STEP * (count + 1));
    for (let index = 1; index <= count; index++) result.push(from + gap * index);
    start = end;
  }
  return result;
}

/** Signs people already type at the start of a line: «# » title, «- » list, «1. » numbers, «[] » task, «> » highlight. */
export function readLine(text: string, otherwise: ClientNoteKind = 'text'): { kind: ClientNoteKind; text: string; done?: boolean } {
  const task = /^\s*(?:[-*]\s+)?\[( ?|[xX])\]\s+/.exec(text);
  if (task) return { kind: 'task', text: text.slice(task[0].length), ...(/x/i.test(task[1]) ? { done: true } : {}) };
  const heading = /^(#{1,6})\s+/.exec(text);
  if (heading) return { kind: heading[1].length === 1 ? 'heading' : 'subheading', text: text.slice(heading[0].length) };
  const bullet = /^\s*[-*•]\s+/.exec(text);
  if (bullet) return { kind: 'bullet', text: text.slice(bullet[0].length) };
  const number = /^\s*\d{1,3}[.)]\s+/.exec(text);
  if (number) return { kind: 'number', text: text.slice(number[0].length) };
  const callout = /^>\s+/.exec(text);
  if (callout) return { kind: 'callout', text: text.slice(callout[0].length) };
  return { kind: otherwise, text };
}

/** After Enter a list goes on; after a title or a paragraph there is plain text. */
export const kindAfter = (kind: ClientNoteKind): ClientNoteKind => kind === 'bullet' || kind === 'number' || kind === 'task' ? kind : 'text';

/** Tasks to do, the nearest deadline first and then as they stand in the page; and the ones done, the last one first. */
export function noteTasks(lines: readonly ClientNote[]): { todo: ClientNote[]; done: ClientNote[] } {
  const tasks = lines.filter(line => line.kind === 'task' && line.text.trim());
  const when = (line: ClientNote) => line.dueOn ? `${line.dueOn} ${line.dueTime ?? '24:00'}` : '9999';
  return {
    todo: tasks.filter(line => !line.doneAt).sort((a, b) => when(a).localeCompare(when(b))),
    done: tasks.filter(line => line.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)),
  };
}

/** For each customer, the first task to do and whether it is for today or late. */
export interface NextTask { task: ClientNote; due: boolean }
export function nextTasks(notes: readonly ClientNote[], now: Date | number = Date.now()): Map<string, NextTask> {
  const today = romeDate(now);
  const next = new Map<string, NextTask>();
  for (const task of noteTasks(notes).todo) if (!next.has(task.clientId)) next.set(task.clientId, { task, due: !!task.dueOn && task.dueOn <= today });
  return next;
}

export interface TaskGroup { id: 'late' | 'today' | 'next' | 'open'; label: string; tasks: ClientNote[] }

/** Tasks to do, already in order, under the day they are for. Empty groups are left out. */
export function taskGroups(todo: readonly ClientNote[], now: Date | number = Date.now()): TaskGroup[] {
  const today = romeDate(now);
  const groups: TaskGroup[] = [
    { id: 'late', label: 'In ritardo', tasks: todo.filter(task => task.dueOn && task.dueOn < today) },
    { id: 'today', label: 'Oggi', tasks: todo.filter(task => task.dueOn === today) },
    { id: 'next', label: 'Prossimi giorni', tasks: todo.filter(task => task.dueOn && task.dueOn > today) },
    { id: 'open', label: 'Senza scadenza', tasks: todo.filter(task => !task.dueOn) },
  ];
  return groups.filter(group => group.tasks.length);
}

const clock = new Intl.DateTimeFormat('it-IT', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export type DueTone = 'late' | 'today' | 'later';
export function dueLabel(dueOn: string, now: Date | number = Date.now(), time?: string): { text: string; tone: DueTone } {
  const days = daysBetween(romeDate(now), dueOn);
  const at = time ? ` alle ${time}` : '';
  if (days < 0) return { text: days === -1 ? 'Scaduta ieri' : `Scaduta da ${-days} giorni`, tone: 'late' };
  if (days === 0) return time && time < clock.format(now) ? { text: `Scaduta alle ${time}`, tone: 'late' } : { text: time ? `Oggi${at}` : 'Entro oggi', tone: 'today' };
  const day = days === 1 ? 'domani' : `il ${formatDay(dueOn, now)}`;
  return { text: time ? `${day[0].toUpperCase()}${day.slice(1)}${at}` : `Entro ${day}`, tone: 'later' };
}
