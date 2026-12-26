// One page of notes while it is on screen: what is written here, what is already stored, and what is still to
// be saved. The editor and the list of tasks both read and change it. No React, no network of its own.
import type { ClientNote } from '../../types.ts';
import { changeNote, newNote, placeLines, sameNote, sortNotes, type NoteChange, type NoteLine, type NoteSubject } from './clientNotes.ts';

export interface NotesStore {
  notes: readonly ClientNote[];
  save: (note: ClientNote, isNew: boolean) => Promise<void> | void;
  remove: (note: ClientNote) => Promise<void> | void;
}
export interface NotesView {
  /** The page, top to bottom. A new array only when something in it changed. */
  lines: readonly ClientNote[];
  saving: 'idle' | 'saved' | 'failed';
}

/** Pause in the writing after which it is saved; leaving the page saves at once. */
export const SAVE_AFTER = 1500;

export class NotesPage {
  view: NotesView = { lines: [], saving: 'idle' };
  /** Set by the editor while it is on screen. */
  focusLine: ((id: string) => void) | null = null;
  private readonly subject: NoteSubject;
  private readonly onError: (error: unknown) => void;
  private store: NotesStore | null = null;
  /** What the device copy holds, line by line. */
  private readonly stored = new Map<string, ClientNote>();
  /** Removed here: a copy read before the removal must not bring them back. */
  private readonly removed = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<void> = Promise.resolve();

  constructor(subject: NoteSubject, onError: (error: unknown) => void = () => {}) {
    this.subject = subject;
    this.onError = onError;
  }

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  readonly snapshot = () => this.view;
  private show(next: Partial<NotesView>) {
    this.view = { ...this.view, ...next };
    for (const listener of this.listeners) listener();
  }

  /** The device copy changed, here or on another device: lines being written here win, the others follow it. */
  receive(store: NotesStore): void {
    this.store = store;
    const { lines } = this.view;
    const mine = new Map(lines.map(line => [line.id, line]));
    const incoming = new Set<string>();
    for (const note of store.notes) {
      incoming.add(note.id);
      if (this.removed.has(note.id)) continue;
      const before = this.stored.get(note.id);
      const line = mine.get(note.id);
      this.stored.set(note.id, note);
      if (line ? before && sameNote(line, before) && !sameNote(line, note) : !before) mine.set(note.id, note);
    }
    for (const id of this.removed) if (!incoming.has(id)) this.removed.delete(id);
    for (const [id, before] of [...this.stored]) {
      if (incoming.has(id)) continue;
      this.stored.delete(id);
      const line = mine.get(id);
      if (line && sameNote(line, before)) mine.delete(id);
    }
    const next = sortNotes([...mine.values()]);
    if (next.length !== lines.length || next.some((line, index) => line !== lines[index])) this.show({ lines: next });
  }

  /** The whole page as written in the editor, in order. */
  write(lines: readonly (NoteLine & { id: string })[]): void {
    const known = new Map(this.view.lines.map(line => [line.id, line]));
    const places = placeLines(lines.map(line => (known.get(line.id) ?? this.stored.get(line.id))?.position));
    this.put(lines.map((line, index) => {
      const before = known.get(line.id) ?? this.stored.get(line.id);
      if (!before) return newNote(line, { ...this.subject, id: line.id, position: places[index] });
      const next = changeNote(before, { runs: undefined, dueOn: null, dueTime: null, assignee: null, doneAt: null, ...line, position: places[index] });
      return sameNote(next, before) ? before : next;
    }));
  }

  change(id: string, change: NoteChange): void {
    this.put(this.view.lines.map(line => line.id === id ? changeNote(line, change) : line), true);
  }

  /** A line at the end of the page. A blank one left there gives it its place. */
  append(line: NoteLine): string {
    const { lines } = this.view;
    const last = lines[lines.length - 1];
    if (last && last.kind === 'text' && !last.text) {
      this.put([...lines.slice(0, -1), changeNote(last, line)], true);
      return last.id;
    }
    const added = newNote(line, { ...this.subject, position: (last?.position ?? 0) + 1024 });
    this.put([...lines, added], true);
    return added.id;
  }

  private put(lines: readonly ClientNote[], soon = false) {
    const before = this.view.lines;
    if (lines.length === before.length && lines.every((line, index) => line === before[index])) return;
    for (const line of lines) this.removed.delete(line.id);
    this.show({ lines, saving: this.view.saving === 'failed' ? 'failed' : 'idle' });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), soon ? 0 : SAVE_AFTER);
  }

  private pending(): { gone: ClientNote[]; changed: ClientNote[] } {
    const { lines } = this.view;
    const ids = new Set(lines.map(line => line.id));
    const lastWritten = lines.reduce((last, line, index) => line.text ? index : last, -1);
    return {
      gone: [...this.stored.values()].filter(note => !ids.has(note.id)),
      // A blank line nobody wrote under is not worth a row.
      changed: lines.filter((line, index) => {
        const stored = this.stored.get(line.id);
        return stored ? !sameNote(stored, line) : !!line.text || index < lastWritten;
      }),
    };
  }

  /** Stores what changed, one line at a time and never twice at once. */
  readonly flush = (): Promise<void> => {
    clearTimeout(this.timer);
    this.work = this.work.then(async () => {
      let wrote = false;
      try {
        for (;;) {
          const { store } = this;
          if (!store) return;
          const { gone: [gone], changed: [line] } = this.pending();
          if (gone) {
            await store.remove(gone);
            this.stored.delete(gone.id);
            if (!this.view.lines.some(other => other.id === gone.id)) this.removed.add(gone.id);
          } else if (line) {
            await store.save(line, !this.stored.has(line.id));
            this.stored.set(line.id, line);
          } else break;
          wrote = true;
        }
        if (wrote) this.show({ saving: 'saved' });
      } catch (error) {
        this.onError(error);
        this.show({ saving: 'failed' });
      }
    });
    return this.work;
  };
}
