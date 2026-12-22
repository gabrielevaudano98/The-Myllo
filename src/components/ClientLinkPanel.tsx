// Customer link of the quote (#57), under «Invia il preventivo»: state of the link, «Aperto il», the
// customer's answers and «Revoca link». Lazy loaded; renders nothing until there is something to show.
import React, { useState } from 'react';
import { Button, Dialog } from '../../components/ui';
import { summarizeClientLink, type ClientLinkState } from '../domain/clientLink';
import { REJECT_REASONS } from '../domain/quoteLifecycle';
import { useClientLink } from '../hooks/useClientLink';

const full = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: 'numeric', month: 'long', year: 'numeric' });
const at = (iso: string) => <time dateTime={iso}>{full.format(new Date(iso))}</time>;
// A link created from the offer validity ends at midnight: the day shown is the last one it works.
const lastDay = (iso: string) => <time dateTime={iso}>{day.format(Date.parse(iso) - 1000)}</time>;

function stateLine(link: ClientLinkState) {
  switch (link.kind) {
    case 'active': return <><strong>Link attivo</strong>, scade il {lastDay(link.expiresAt)}</>;
    case 'revoked': return <><strong>Link revocato</strong> il {at(link.at)}</>;
    case 'expired': return <><strong>Link scaduto</strong> il {lastDay(link.at)}</>;
    case 'superseded': return <>Il link mandato riguarda una versione precedente: il cliente non vede più il documento.</>;
    default: return null;
  }
}

export interface ClientLinkPanelProps {
  quoteId: string;
  userId: string | null;
  lastSentRevisionId: string | null;
}

const ClientLinkPanel: React.FC<ClientLinkPanelProps> = ({ quoteId, userId, lastSentRevisionId }) => {
  const { activity, online, revoke } = useClientLink(quoteId, userId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const summary = activity && summarizeClientLink(activity.shares, activity.responses, lastSentRevisionId);
  if (!summary) return null;

  const confirmRevoke = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await revoke(summary.liveShareIds);
      setNotice({ tone: 'ok', text: 'Link revocato: il cliente non può più aprirlo.' });
    } catch {
      setNotice({ tone: 'error', text: 'Non riesco a revocare il link. Controlla la connessione e riprova.' });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const hasCurrentLink = summary.link.kind === 'active' || summary.link.kind === 'revoked' || summary.link.kind === 'expired';

  return (
    <section aria-labelledby="client-link-title" className="grid gap-2 border-t border-line pt-2 text-sm text-ink">
      <h3 id="client-link-title" className="m-0 text-sm font-semibold">Link per il cliente</h3>
      {summary.link.kind !== 'none' && <p className="m-0">{stateLine(summary.link)}</p>}
      {/* The read-only page records no openings: only what older links had already recorded is shown. */}
      {hasCurrentLink && summary.firstOpenedAt && <p className="m-0 text-ink-muted">
        Aperto il {at(summary.firstOpenedAt)}{summary.openCount > 1 && summary.lastOpenedAt && <> · {summary.openCount} aperture, l’ultima il {at(summary.lastOpenedAt)}</>}
      </p>}
      {summary.responses.length > 0 && <ul aria-label="Risposte del cliente" className="m-0 grid list-none gap-2 p-0">
        {summary.responses.map(r => {
          const reason = REJECT_REASONS.find(option => option.id === r.rejectReason)?.label;
          return (
            <li key={r.id} className="min-w-0 break-words rounded-lg border border-line bg-surface px-3 py-2">
              <p className="m-0">
                <strong>{r.kind === 'accept' ? 'Accettato' : r.kind === 'reject' ? 'Rifiutato' : 'Domanda'}</strong>
                {r.signerName ? ` · ${r.signerName}` : ''} · {at(r.createdAt)}
                {r.older && <span className="text-ink-muted"> · versione precedente</span>}
              </p>
              {reason && <p className="m-0 text-ink-muted">Motivo: {reason}</p>}
              {r.message
                ? <p className="m-0 whitespace-pre-wrap">{r.message}</p>
                : r.kind === 'question' && <p className="m-0 text-ink-muted">Ha scelto di scriverti (WhatsApp, telefono o email).</p>}
            </li>
          );
        })}
      </ul>}
      {summary.liveShareIds.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={!online || busy} aria-describedby={online ? undefined : 'client-link-offline'} onClick={() => setConfirming(true)}>Revoca link</Button>
        {!online && <span id="client-link-offline" className="text-ink-muted">Si può revocare quando torni online.</span>}
      </div>}
      {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`m-0 ${notice.tone === 'error' ? 'text-danger' : 'text-success'}`}>{notice.text}</p>}
      <Dialog
        open={confirming}
        onClose={() => { if (!busy) setConfirming(false); }}
        title="Revocare il link?"
        description="Il cliente non potrà più aprire il preventivo dal link. Per farglielo rivedere dovrai mandargliene uno nuovo."
        footer={<>
          <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Annulla</Button>
          <Button variant="danger-solid" loading={busy} onClick={() => void confirmRevoke()}>Revoca il link</Button>
        </>}
      />
    </section>
  );
};

export default ClientLinkPanel;
