import { useEffect, useState } from 'react';
import { pendingLostChanges, removeLostWorkspace } from '../services/workspaceCleanup';
import { logger } from '../services/logger';
import { Button } from '../../components/ui';

/**
 * Shown instead of the workspace when the account was removed from an impresa
 * (#55): says what will be lost, then removes that impresa's local data.
 */
export function WorkspaceLostNotice({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const [pending, setPending] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    pendingLostChanges(userId, workspaceId).then(
      count => { if (active) setPending(count); },
      error => { logger.warn('workspace.pending_unreadable', { error }); if (active) setPending(null); });
    return () => { active = false; };
  }, [userId, workspaceId]);

  const remove = () => {
    setBusy(true);
    setFailed(false);
    removeLostWorkspace(userId, workspaceId).catch(error => {
      logger.warn('workspace.cleanup_failed', { error });
      setFailed(true);
      setBusy(false);
    });
  };

  return <div role="alert" className="min-h-screen flex flex-col gap-4 items-center justify-center p-6 text-center">
    <h1 className="text-2xl">Non hai più accesso a questa impresa</h1>
    <p>
      {pending === undefined ? 'Controllo delle modifiche in sospeso…'
        : pending === null ? 'Le eventuali modifiche non ancora sincronizzate andranno perse.'
          : pending === 0 ? 'Non ci sono modifiche in sospeso.'
            : pending === 1 ? '1 modifica non ancora sincronizzata andrà persa.'
              : `${pending} modifiche non ancora sincronizzate andranno perse.`}
      {' '}I dati di quell’impresa salvati su questo dispositivo verranno cancellati.
    </p>
    {failed && <p>Non è stato possibile cancellare i dati. Chiudi le altre schede di Myllo e riprova.</p>}
    <Button disabled={busy || pending === undefined} onClick={remove}>Cancella dal dispositivo e continua</Button>
  </div>;
}
