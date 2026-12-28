import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';
import type { NotesPage } from '../domain/notesPage';
import type { ClientNotesSource } from '../hooks/useClientNotes';
import { useNotesView } from '../hooks/useNotesPage';
import type { TeamMember } from '../hooks/useTeam';
import { importWithRetry } from '../services/chunkRecovery';
import { logger } from '../services/logger';
import { NoteDictation, type NoteVoice } from './notes/NoteDictation';
import { NoteLines } from './notes/NoteLines';
import type { NoteEditorProps } from './notes/NoteEditor';

/** «Note» of a customer, a cantiere or a quote: one free page each, never on the document. The editor is loaded only here. */
export const ClientNotes: React.FC<{ page: NotesPage; source: ClientNotesSource; team: readonly TeamMember[]; nameOf: (userId: string) => string; /** Inside a dialog that already has the title. */ embedded?: boolean }> = ({ page, source, team, nameOf, embedded }) => {
  const { lines, saving } = useNotesView(page);
  const { available, canWrite } = source;
  const [Editor, setEditor] = useState<React.ComponentType<NoteEditorProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const voice = useRef<NoteVoice | null>(null);
  const wanted = available && canWrite && !Editor && !failed;
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    importWithRetry(() => import('./notes/NoteEditor')).then(module => { if (active) setEditor(() => module.NoteEditor); })
      .catch(error => { logger.warn('notes.editor_failed', { error: (error as Error)?.name }); if (active) setFailed(true); });
    return () => { active = false; };
  }, [wanted]);

  if (!available || (!canWrite && !lines.some(line => line.text))) return null;
  return <section className={embedded ? 'client-notes client-notes--embedded' : 'client-card client-notes'} aria-labelledby="client-notes-title">
    <div className="client-notes__head">
      <h2 id="client-notes-title" className={embedded ? 'sr-only' : 'client-sheet__h2'}>Note interne</h2>
      <span role="status" className="client-notes__saved">{saving === 'saved' ? 'Salvato' : ''}</span>
      {canWrite && Editor && <NoteDictation voice={voice} onEnd={() => void page.flush()} />}
    </div>
    {canWrite && Editor ? <Editor page={page} team={team} nameOf={nameOf} voice={voice} /> : <>
      {canWrite && <div className="note-tools" aria-hidden="true" />}
      <NoteLines lines={lines} nameOf={nameOf} />
    </>}
    {(saving === 'failed' || failed) && <div role="status" className="client-notes__status">
      {saving === 'failed' ? <><span>Note interne non salvate.</span><Button variant="ghost" onClick={() => void page.flush()}>Riprova</Button></>
        : <><span>Per scrivere le note interne serve la rete.</span><Button variant="ghost" onClick={() => setFailed(false)}>Riprova</Button></>}
    </div>}
  </section>;
};
