// Notes about one customer: device copy first, then the server; writes are queued (outbox/clientNoteOps).
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ClientNote } from '../../types';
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

/** The notes about every customer. */
export function useAllNotes(enabled = true): ClientNotesSource {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const [data, setData] = useState<LoadedNotes>({ items: [], state: 'unknown', fresh: false });

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    let answered = false;
    void loadLocalClientNotes(userId).then(loaded => { if (active && !answered) setData(loaded); }).catch(() => {});
    const refresh = () => loadClientNotes(userId).then(loaded => { answered = true; if (active) setData(loaded); })
      .catch(error => { logger.warn('notes.load_failed', { error: (error as Error)?.name }); });
    void refresh();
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

export function useClientNotes(clientId: string, enabled = true): ClientNotesSource {
  const all = useAllNotes(enabled);
  const notes = useMemo(() => all.notes.filter(note => note.clientId === clientId), [all.notes, clientId]);
  const { available, canWrite, save, remove } = all;
  return useMemo(() => ({ notes, available, canWrite, save, remove }), [notes, available, canWrite, save, remove]);
}
