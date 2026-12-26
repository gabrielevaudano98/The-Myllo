// Notes about the customers, their cantieri and quotes: device copy first, then the server; writes are queued (outbox/clientNoteOps).
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ClientNote } from '../../types';
import { useNotesShown } from '../contexts/NotesContext';
import { subjectKey, type NoteSubject } from '../domain/clientNotes';
import { SessionContext } from '../contexts/SessionContext';
import { loadClientNotes, loadLocalClientNotes, removeClientNote, stageClientNote, type LoadedNotes } from '../services/outbox/clientNoteOps';
import { scheduleSync } from '../services/offline';
import { activeRole } from '../services/workspace';
import { logger } from '../services/logger';

export interface ClientNotesSource {
  notes: ClientNote[];
  /** False on a server without migration 0017, or never asked: nothing is shown. */
  available: boolean;
  canWrite: boolean;
  save: (note: ClientNote, isNew: boolean) => Promise<void> | void;
  remove: (note: ClientNote) => Promise<void> | void;
}

/** Every note of the impresa. */
function useAllNotes(enabled = true): ClientNotesSource {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const [data, setData] = useState<LoadedNotes>({ items: [], state: 'unknown', fresh: false });

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    let answered = false;
    void loadLocalClientNotes(userId).then(loaded => { if (active && !answered) setData(loaded); }).catch(() => {});
    // Offline the device copy is all there is: the «online» event asks the server later.
    const refresh = () => { if (navigator.onLine) void loadClientNotes(userId).then(loaded => { answered = true; if (active) setData(loaded); })
      .catch(error => { logger.warn('notes.load_failed', { error: (error as Error)?.name }); }); };
    refresh();
    window.addEventListener('online', refresh);
    return () => { active = false; window.removeEventListener('online', refresh); };
  }, [enabled, userId]);

  const sync = useCallback(() => { if (userId && navigator.onLine) scheduleSync(userId); }, [userId]);
  const save = useCallback(async (note: ClientNote, isNew: boolean) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await stageClientNote(note, userId, { isNew });
    setData(previous => ({ ...previous, items: [...previous.items.filter(other => other.id !== note.id), note] }));
    sync();
  }, [userId, sync]);
  const remove = useCallback(async (note: ClientNote) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    await removeClientNote(note, userId);
    setData(previous => ({ ...previous, items: previous.items.filter(other => other.id !== note.id) }));
    sync();
  }, [userId, sync]);

  const notes = data.items;
  const role = userId ? activeRole(userId) : null;
  const available = data.state === 'ready';
  const canWrite = role === 'owner' || role === 'member';
  return useMemo(() => ({ notes, available, canWrite, save, remove }), [notes, available, canWrite, save, remove]);
}

const HIDDEN: ClientNotesSource = { notes: [], available: false, canWrite: false, save: () => {}, remove: () => {} };

/** The notes to show: the ones of a preview, or those of the account; none while «Note e attività» is off. */
export function useNotes(given?: ClientNotesSource): ClientNotesSource {
  const shown = useNotesShown();
  const own = useAllNotes(shown && !given);
  return shown ? given ?? own : HIDDEN;
}

/** The page of one subject out of all the notes. */
export function useNotesAbout(source: ClientNotesSource, subject: NoteSubject): ClientNotesSource {
  const key = subjectKey(subject);
  return useMemo(() => ({ ...source, notes: source.notes.filter(note => subjectKey(note) === key) }), [source, key]);
}
