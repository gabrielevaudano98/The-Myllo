// Slot `quote-share` (docs/UI-SLOTS-004.md, #57, ADR 0013 §9): «WhatsApp · Copia link · Email».
// Presentation only: data in, callbacks out. Not mounted yet: P3-A puts it at the bottom of the summary
// step, in place of the current send buttons. Every promise is true: «Inviato» only after the user
// confirms an external share, «Email inviata» only when the provider accepted it.
import React, { useState } from 'react';
import { Link2, Mail, MessageCircle } from 'lucide-react';
import { Button, Dialog } from '../../components/ui';

export type ShareChannel = 'whatsapp' | 'copy' | 'email';

export type ShareOutcome =
  | { kind: 'shared'; needsConfirmation: boolean }
  | { kind: 'sent' }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string; retry?: boolean };

export interface QuoteShareBarProps {
  /** Customer area active (0008 + flag). false → WhatsApp shares the PDF, «Copia link» hidden. */
  linkAvailable: boolean;
  online: boolean;
  /** Delivery checks that block sending: the reason is shown, never a silent disabled button. */
  blocked?: { message: string; onFix?: () => void };
  busy?: ShareChannel | null;
  hasClientPhone: boolean;
  hasClientEmail: boolean;
  onShare: (channel: ShareChannel) => Promise<ShareOutcome>;
  /** After an external channel: «Sì, l'ho mandato» → revision recorded and status Inviato. Resolves with what to say about the link. */
  onConfirmSent: (channel: ShareChannel) => void | Promise<ShareNotice | void>;
  /** «Ricordami di richiamare» offered after the confirmation (slot home-todo). */
  onRemindLater?: (days: 3 | 7) => void;
}

export type ShareNotice = { tone: 'ok' | 'info' | 'error'; text: string };
type Notice = ShareNotice & { retry?: ShareChannel } | null;

/** What the user reads once the server has answered about the link (services/outbox/shareOps). */
export function linkNotice(result: { state: 'active' } | { state: 'pending' } | { state: 'refused'; code: string }): ShareNotice {
  if (result.state === 'active') return { tone: 'ok', text: 'Link attivo: il cliente può aprirlo.' };
  if (result.state === 'pending') return { tone: 'info', text: 'Il link non è ancora attivo: si attiva quando la sincronizzazione è completa.' };
  if (result.code === 'MYLLO_OFFER_EXPIRED') return { tone: 'error', text: 'Il link non funziona: la validità dell’offerta è scaduta.' };
  return { tone: 'error', text: 'Il link non funziona e il cliente non può aprirlo. Ricarica la pagina, controlla il riepilogo e mandane uno nuovo.' };
}

const CHANNEL_LABEL: Record<ShareChannel, string> = { whatsapp: 'WhatsApp', copy: 'Copia link', email: 'Email' };

export const QuoteShareBar: React.FC<QuoteShareBarProps> = ({
  linkAvailable, online, blocked, busy = null, hasClientPhone, hasClientEmail, onShare, onConfirmSent, onRemindLater,
}) => {
  const [notice, setNotice] = useState<Notice>(null);
  const [confirming, setConfirming] = useState<ShareChannel | null>(null);
  const [remind, setRemind] = useState(false);
  const channels: ShareChannel[] = linkAvailable ? ['whatsapp', 'copy', 'email'] : ['whatsapp', 'email'];
  const disabled = !!blocked || busy !== null;

  const share = async (channel: ShareChannel) => {
    setNotice(null);
    let outcome: ShareOutcome;
    try {
      outcome = await onShare(channel);
    } catch {
      outcome = { kind: 'error', message: 'Invio non riuscito. Riprova.', retry: true };
    }
    if (outcome.kind === 'shared') {
      if (channel === 'copy') setNotice({ tone: 'ok', text: online ? 'Link copiato.' : 'Link copiato. Il cliente lo vedrà dopo la sincronizzazione.' });
      if (outcome.needsConfirmation) setConfirming(channel);
      else void confirmed(channel);
    } else if (outcome.kind === 'sent') {
      setNotice({ tone: 'ok', text: online ? 'Email inviata al cliente.' : 'Email in coda: verrà inviata alla connessione.' });
    } else if (outcome.kind === 'error') {
      setNotice({ tone: 'error', text: outcome.message, ...(outcome.retry ? { retry: channel } : {}) });
    }
  };

  const confirmed = async (channel: ShareChannel) => {
    if (linkAvailable) setNotice({ tone: 'info', text: 'Attivo il link…' });
    const result = await onConfirmSent(channel);
    if (linkAvailable) setNotice(result ?? null);
  };
  // «Non ancora»: with a link in the clipboard or in WhatsApp, say that it does not open yet.
  const notYet = () => {
    if (linkAvailable) setNotice({ tone: 'info', text: 'Il link non è ancora attivo: il cliente non può aprirlo.' });
    closeDialog();
  };
  const closeDialog = () => { setConfirming(null); setRemind(false); };
  const confirmSent = () => {
    if (!confirming) return;
    void confirmed(confirming);
    if (onRemindLater) setRemind(true);
    else closeDialog();
  };

  const hints: string[] = [];
  if (!hasClientPhone) hints.push('Il cliente non ha un telefono: con WhatsApp sceglierai tu il contatto.');
  if (!hasClientEmail) hints.push('Per l’email aggiungi l’indirizzo del cliente.');
  if (!online) hints.push(linkAvailable ? 'Sei offline: puoi copiare il link, il cliente lo vedrà dopo la sincronizzazione.' : 'Sei offline: l’email partirà alla connessione.');

  return (
    <section aria-label="Invia il preventivo al cliente" className="grid gap-2">
      {blocked && (
        <div id="quote-share-blocked" role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-warning bg-warning-surface px-3 py-2 text-sm text-ink">
          <span>{blocked.message}</span>
          {blocked.onFix && <Button variant="outline" onClick={blocked.onFix}>Correggi</Button>}
        </div>
      )}
      <div role="group" aria-label="Canali di invio" className={`grid gap-2 ${channels.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {channels.map(channel => (
          <Button
            key={channel}
            variant="secondary"
            size="lg"
            fullWidth
            disabled={disabled}
            loading={busy === channel}
            aria-describedby={blocked ? 'quote-share-blocked' : undefined}
            iconStart={channel === 'whatsapp' ? <MessageCircle aria-hidden="true" size={18} /> : channel === 'copy' ? <Link2 aria-hidden="true" size={18} /> : <Mail aria-hidden="true" size={18} />}
            onClick={() => void share(channel)}
            data-channel={channel}
          >
            {CHANNEL_LABEL[channel]}
          </Button>
        ))}
      </div>
      {hints.length > 0 && <ul className="m-0 grid gap-1 p-0 text-sm text-ink-muted">{hints.map(hint => <li key={hint} className="list-none">{hint}</li>)}</ul>}
      {notice && (
        <div role={notice.tone === 'error' ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-2 text-sm ${notice.tone === 'error' ? 'text-danger' : notice.tone === 'info' ? 'text-ink' : 'text-success'}`}>
          <span>{notice.text}</span>
          {notice.retry && <Button variant="ghost" onClick={() => void share(notice.retry!)}>Riprova</Button>}
        </div>
      )}
      <Dialog
        open={confirming !== null}
        onClose={remind ? closeDialog : notYet}
        title={remind ? 'Vuoi un promemoria?' : linkAvailable ? 'Attivare il link per il cliente?' : 'L’hai mandato al cliente?'}
        description={remind ? 'Ti ricordiamo di richiamare il cliente se non risponde.' : linkAvailable ? 'Il cliente può aprire il link solo dopo l’attivazione. Il preventivo passa a «Inviato».' : 'Il preventivo passa a «Inviato» solo se l’hai mandato davvero.'}
        footer={remind ? (
          <>
            <Button variant="ghost" onClick={closeDialog}>No, grazie</Button>
            <Button variant="secondary" onClick={() => { onRemindLater?.(7); closeDialog(); }}>Tra 7 giorni</Button>
            <Button variant="primary" onClick={() => { onRemindLater?.(3); closeDialog(); }}>Tra 3 giorni</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={notYet}>Non ancora</Button>
            <Button variant="primary" onClick={confirmSent} data-autofocus>{linkAvailable ? 'Attiva il link' : 'Sì, l’ho mandato'}</Button>
          </>
        )}
      />
    </section>
  );
};

export default QuoteShareBar;
