// The page of notes of one customer while its sheet is open, shared by the editor and the list of tasks.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { NotesPage, type NotesView } from '../domain/notesPage';
import { logger } from '../services/logger';
import type { ClientNotesSource } from './useClientNotes';

export function useNotesPage(clientId: string, source: ClientNotesSource): NotesPage {
  const make = () => new NotesPage(clientId, error => logger.warn('notes.save_failed', { error: (error as Error)?.name }));
  const [held, setHeld] = useState(() => ({ clientId, page: make() }));
  // Another customer in the same place: another page.
  const current = held.clientId === clientId ? held : { clientId, page: make() };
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
