import React, { useState, useSyncExternalStore } from 'react';
import { Button, InlineStatus } from '../../components/ui';
import { useAuth } from '../hooks/useAuth';
import { queueStatus } from '../services/offline';
import { applyUpdate, getPwaState, reloadOutdated, subscribePwa, type UpdateResult } from '../services/pwa';

const refusals: Partial<Record<UpdateResult, string>> = {
  unsaved: 'Salva o chiudi il lavoro in corso, poi premi Aggiorna.',
  queue: 'Ci sono modifiche da sincronizzare. Aggiorna dopo la sincronizzazione.',
  'other-tabs': 'C’è lavoro aperto in un’altra scheda di Myllo. Salvalo o chiudi la scheda, poi riprova.',
  unavailable: 'Aggiornamento non disponibile. Riprova più tardi.',
};

export const UpdateBanner: React.FC = () => {
  const { updateReady, outdated } = useSyncExternalStore(subscribePwa, getPwaState);
  const { userId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState('');
  const [later, setLater] = useState(false);
  // No «Più tardi» here: old code next to a newer build can record a send with old data.
  if (outdated) return <div className="mx-auto w-full max-w-5xl px-4 pt-3" data-pwa="outdated">
    <InlineStatus tone="warning" title="Questa scheda usa una versione vecchia di Myllo"
      action={<Button variant="outline" onClick={() => setRefusal(reloadOutdated() === 'unsaved' ? 'Salva o chiudi il lavoro in corso, poi premi Ricarica.' : '')}>Ricarica</Button>}>
      {refusal || 'Myllo è stato aggiornato in un’altra scheda. Ricarica prima di inviare preventivi.'}
    </InlineStatus>
  </div>;
  if (!updateReady || later) return null;

  const update = async () => {
    setBusy(true);
    setRefusal('');
    // Entries only a newer build understands (quarantined) must not block that very update.
    const result = await applyUpdate(async () => {
      if (!userId) return 0;
      const status = await queueStatus(userId);
      return status.count - status.quarantined;
    });
    setRefusal(refusals[result] ?? '');
    if (result !== 'activating') setBusy(false);
  };

  return <div className="mx-auto w-full max-w-5xl px-4 pt-3" data-pwa="update">
    <InlineStatus tone="info" title="È pronta una nuova versione di Myllo"
      action={<div className="flex flex-wrap gap-2">
        <Button variant="outline" loading={busy} onClick={() => void update()}>Aggiorna</Button>
        <Button variant="ghost" onClick={() => setLater(true)}>Più tardi</Button>
      </div>}>
      {refusal || 'Aggiorna quando hai finito: la pagina si ricarica.'}
    </InlineStatus>
  </div>;
};
