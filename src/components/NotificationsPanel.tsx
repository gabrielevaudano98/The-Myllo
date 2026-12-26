import React, { useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button, Card, InlineStatus } from '../../components/ui';
import { disablePush, enablePush, pushErrorText, pushState, samplePush, type PushState } from '../services/pushDevice';

const TEXT: Record<PushState, { title: string; description: string }> = {
  on: { title: 'Le notifiche sono attive su questo dispositivo', description: 'Per riceverle anche altrove, attivale da quel telefono o computer.' },
  off: { title: 'Le notifiche sono spente su questo dispositivo', description: 'Quando le attivi, il dispositivo ti chiede il permesso: rispondi «Consenti».' },
  blocked: { title: 'Le notifiche sono bloccate dal browser', description: 'Apri le impostazioni del sito dal lucchetto accanto all’indirizzo, oppure le impostazioni del telefono alla voce Myllo. Consenti le notifiche e torna qui.' },
  'needs-install': { title: 'Prima aggiungi Myllo alla schermata Home', description: 'Su iPhone e iPad le notifiche arrivano solo così. Bastano tre passi.' },
  unsupported: { title: 'Questo browser non riceve notifiche', description: 'Prova con una versione aggiornata di Chrome, Edge, Firefox o Safari.' },
  native: { title: 'In questa app le notifiche non ci sono ancora', description: 'Per riceverle apri Myllo dal browser del telefono.' },
  unavailable: { title: 'Le notifiche non sono ancora disponibili', description: 'Troverai qui il pulsante per attivarle.' },
};

export interface NotificationsPanelProps {
  userId: string;
  /** For fixtures: a state instead of the one of this browser. */
  state?: PushState;
}

/** «Notifiche» in Impostazioni: on or off for this device, and what arrives. */
export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({ userId, state: given }) => {
  const [state, setState] = useState<PushState>(() => given ?? pushState(userId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try { await action(); } catch (failure) { setError(pushErrorText(failure)); }
    setState(given ?? pushState(userId));
    setBusy(false);
  }

  return <>
    <Card title={TEXT[state].title} description={TEXT[state].description}>
      {state === 'needs-install' && <ol className="push-steps">
        <li>Tocca il pulsante Condividi di Safari.</li>
        <li>Scegli «Aggiungi alla schermata Home».</li>
        <li>Apri Myllo dalla nuova icona e torna in questa pagina.</li>
      </ol>}
      {state === 'off' && <Button loading={busy} iconStart={<BellRing size={18} aria-hidden="true" />} onClick={() => void run(() => enablePush(userId))}>Attiva le notifiche</Button>}
      {state === 'on' && <div className="push-actions">
        <Button variant="outline" disabled={busy} onClick={() => void run(samplePush)}>Mostrami una prova</Button>
        <Button variant="ghost" disabled={busy} onClick={() => void run(disablePush)}>Disattiva</Button>
      </div>}
      {error && <InlineStatus tone="danger" live="polite">{error}</InlineStatus>}
    </Card>
    <Card title="Cosa ti arriva">
      <dl className="push-what">
        <div><dt>Attività con solo il giorno</dt><dd>Alle 8 del mattino, tutte insieme in un solo avviso.</dd></div>
        <div><dt>Attività con un’ora</dt><dd>Un avviso per ognuna, nella mezz’ora prima dell’ora scelta.</dd></div>
        <div><dt>Clienti da richiamare</dt><dd>Alle 8 del giorno scelto, insieme alle attività.</dd></div>
        <div><dt>Se lavorate in più persone</dt><dd>L’avviso arriva a chi è stato assegnato. Senza nessuno assegnato, a chi l’ha scritto.</dd></div>
      </dl>
    </Card>
  </>;
};
