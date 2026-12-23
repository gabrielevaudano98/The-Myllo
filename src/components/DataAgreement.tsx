// Data agreement between the company and Myllo (GDPR art. 28): full text, acceptance by the Titolare with a
// checkbox that is never preselected, and a copy to keep. Lazy loaded: the text is long.
import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { CompanySettings } from '../../types';
import { Button, Dialog, InlineStatus } from '../../components/ui';
import { AGREEMENT_VERSION, linkCompany, missingLinkProfile } from '../domain/clientLinkRules';
import { AGREEMENT_SECTIONS, agreementCopy, agreementHash, type AcceptedAgreement } from '../legal/dataAgreement';
import { agreementsApi, isAgreementsUnavailable } from '../services/remote/agreements';
import { saveTextFile } from '../utils/downloadCsv';

const full = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'long', timeStyle: 'short' });
const saveCopy = (accepted: AcceptedAgreement) => saveTextFile(`Accordo-dati-Myllo-${accepted.version}.txt`, agreementCopy(accepted), 'text/plain;charset=utf-8');

export interface AgreementDialogProps {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  company: CompanySettings;
  onAccepted: (accepted: AcceptedAgreement) => void;
}

export const AgreementDialog: React.FC<AgreementDialogProps> = ({ open, onClose, workspaceId, company, onAccepted }) => {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = linkCompany(company);

  const accept = async () => {
    if (!checked) { setError('Per continuare spunta la casella.'); return; }
    setBusy(true); setError('');
    try { onAccepted(await agreementsApi.accept(workspaceId, controller, await agreementHash())); }
    catch { setError('Accordo non registrato. Controlla la connessione e riprova.'); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} dismissible={!busy} size="wide" title="Accordo sui dati dei clienti"
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Non ora</Button>
        <Button loading={busy} onClick={() => void accept()}>Accetta l’accordo</Button>
      </>}>
      {/* Starts from the top of the text, not from the checkbox below it. */}
      <div className="grid gap-4 text-ink outline-none" tabIndex={-1} data-autofocus>
        <InlineStatus tone="warning" live="off">Bozza per prove interne: non è ancora approvata da un avvocato. Non usarla con clienti reali.</InlineStatus>
        {AGREEMENT_SECTIONS.map(section => (
          <section key={section.title} className="grid gap-2">
            <h3 className="m-0 text-base font-semibold">{section.title}</h3>
            <ul className="m-0 list-disc break-words pl-5 text-sm">{section.items.map(item => <li key={item} className="mb-1">{item}</li>)}</ul>
          </section>
        ))}
        <label className="flex min-h-[44px] items-start gap-3">
          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={checked} disabled={busy}
            aria-invalid={error && !checked ? true : undefined} aria-describedby={error ? 'agreement-error' : undefined}
            onChange={event => { setChecked(event.target.checked); setError(''); }} />
          <span>Ho letto l’accordo sul trattamento dei dati e lo accetto per conto di {controller.name}. Ho il potere di farlo.</span>
        </label>
        {error && <p id="agreement-error" role="alert" className="m-0 text-sm text-danger">{error}</p>}
        <p className="m-0 text-sm text-ink-muted">Versione {AGREEMENT_VERSION}. Registriamo il tuo utente, l’impresa, la data e l’ora.</p>
      </div>
    </Dialog>
  );
};

/** «Accordo sui dati» in Impostazioni: state, acceptance and the copy to keep. Nothing on a server without 0013. */
export const DataAgreementSection: React.FC<{ workspaceId: string; company: CompanySettings; isOwner: boolean }> = ({ workspaceId, company, isOwner }) => {
  const [state, setState] = useState<AcceptedAgreement | 'none' | 'error' | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try { setState(await agreementsApi.current(workspaceId) ?? 'none'); }
    catch (error) { setState(isAgreementsUnavailable(error) ? null : 'error'); }
  }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);
  if (!state) return null;
  const missing = missingLinkProfile(company);

  return (
    <section aria-labelledby="data-agreement-title">
      <h2 id="data-agreement-title">Accordo sui dati dei clienti</h2>
      {state === 'error' ? <InlineStatus tone="offline" action={<Button variant="outline" onClick={() => void load()}>Riprova</Button>}>Non riesco a leggere l’accordo: serve la connessione.</InlineStatus>
        : state === 'none' ? <>
          <p>Serve per mandare il link del preventivo ai clienti. Dice come Myllo conserva i loro dati per conto della tua impresa.</p>
          {!isOwner ? <p>Può accettarlo solo il Titolare dell’impresa.</p>
            : missing.length > 0 ? <p>Prima completa il profilo dell’impresa. Manca: {missing.join(', ')}.</p>
              : <div className="your-data__actions"><Button variant="outline" onClick={() => setOpen(true)}>Leggi e accetta</Button></div>}
        </> : <>
          <p>Accettato il {full.format(new Date(state.acceptedAt))} per {state.controller.name}.</p>
          <p className="your-data__muted">Versione {state.version}</p>
          <div className="your-data__actions"><Button variant="outline" iconStart={<Download size={18} aria-hidden />} onClick={() => saveCopy(state)}>Scarica la copia</Button></div>
        </>}
      {open && <AgreementDialog open onClose={() => setOpen(false)} workspaceId={workspaceId} company={company}
        onAccepted={accepted => { setState(accepted); setOpen(false); }} />}
    </section>
  );
};

export default DataAgreementSection;
