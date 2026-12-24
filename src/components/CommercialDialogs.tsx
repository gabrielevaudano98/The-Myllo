// «Segna l'esito» and «Ricordami di richiamare», from the lists and the client sheet.
import React, { useState } from 'react';
import { Button, Dialog, TextField } from '../../components/ui';
import { REJECT_REASONS, type RejectReason } from '../domain/quoteLifecycle';
import { followUpIn } from '../domain/followUp';
import type { Outcome } from '../hooks/useCommercialActions';
import '../styles/registry.css';

function Choice({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="filter-chip" aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

interface Target { quoteId: string; clientName: string; title: string }
export type CommercialTarget = Target;

export const OutcomeDialog: React.FC<{
  target: Target | null;
  onClose: () => void;
  onConfirm: (quoteId: string, outcome: Outcome, reason?: RejectReason) => void;
}> = ({ target, onClose, onConfirm }) => {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const close = () => { setOutcome(null); setReason(null); onClose(); };
  const confirm = () => {
    if (target && outcome) onConfirm(target.quoteId, outcome, outcome === 'reject' ? reason ?? undefined : undefined);
    close();
  };
  return <Dialog open={!!target} onClose={close} title="Com’è andata?" variant="sheet"
    description={target ? `${target.clientName} · ${target.title}` : undefined}
    footer={<>
      <Button variant="outline" onClick={close}>Annulla</Button>
      <Button disabled={!outcome} onClick={confirm}>Salva esito</Button>
    </>}>
    <div className="outcome">
      <div role="group" aria-label="Esito" className="filter-chips">
        <Choice pressed={outcome === 'accept'} onClick={() => setOutcome('accept')}>Accettato</Choice>
        <Choice pressed={outcome === 'reject'} onClick={() => setOutcome('reject')}>Rifiutato</Choice>
      </div>
      {outcome === 'reject' && <div>
        <p className="outcome__label" id="outcome-reason">Motivo (facoltativo)</p>
        <div role="group" aria-labelledby="outcome-reason" className="filter-chips">
          {REJECT_REASONS.map(option => <Choice key={option.id} pressed={reason === option.id}
            onClick={() => setReason(current => current === option.id ? null : option.id)}>{option.label}</Choice>)}
        </div>
      </div>}
    </div>
  </Dialog>;
};

export const FollowUpDialog: React.FC<{
  target: Target | null;
  onClose: () => void;
  onPick: (quoteId: string, on: string) => void;
}> = ({ target, onClose, onPick }) => {
  const [date, setDate] = useState('');
  const close = () => { setDate(''); onClose(); };
  const pick = (on: string) => { if (target) onPick(target.quoteId, on); close(); };
  const tomorrow = followUpIn(1);
  return <Dialog open={!!target} onClose={close} title="Quando lo richiami?" variant="sheet"
    description={target ? `${target.clientName} · ${target.title}` : undefined}
    footer={<>
      <Button variant="outline" onClick={close}>Annulla</Button>
      <Button disabled={!date || date < tomorrow} onClick={() => pick(date)}>Salva richiamo</Button>
    </>}>
    <div className="outcome">
      <div role="group" aria-label="Richiama" className="filter-chips">
        {([['Domani', 1], ['Tra 3 giorni', 3], ['Tra 7 giorni', 7]] as const).map(([label, days]) =>
          <button key={days} type="button" className="filter-chip" onClick={() => pick(followUpIn(days))}>{label}</button>)}
      </div>
      <TextField label="Oppure scegli la data" type="date" min={tomorrow} value={date} onChange={event => setDate(event.target.value)} />
    </div>
  </Dialog>;
};
