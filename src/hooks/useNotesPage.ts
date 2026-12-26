// The page of notes of a customer, a cantiere or a quote while it is open, shared by the editor and the list of tasks.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { subjectKey, type NoteSubject } from '../domain/clientNotes';
import { NotesPage, type NotesView } from '../domain/notesPage';
import { logger } from '../services/logger';
import type { ClientNotesSource } from './useClientNotes';

export function useNotesPage(subject: NoteSubject, source: ClientNotesSource): NotesPage {
  const key = subjectKey(subject);
  const make = () => new NotesPage(subject, error => logger.warn('notes.save_failed', { error: (error as Error)?.name }));
  const [held, setHeld] = useState(() => ({ key, page: make() }));
  // Another subject in the same place: another page.
  const current = held.key === key ? held : { key, page: make() };
  if (current !== held) setHeld(current);
  const { page } = current;

  useEffect(() => page.receive(source), [page, source]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void page.flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', page.flush);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', page.flush); void page.flush(); };
  }, [page]);
  return page;
}

export const useNotesView = (page: NotesPage): NotesView => useSyncExternalStore(page.subscribe, page.snapshot);
