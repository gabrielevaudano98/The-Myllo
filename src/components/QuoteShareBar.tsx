// Slot `quote-share` (docs/UI-SLOTS-004.md, #57, ADR 0013 §9): «WhatsApp · Copia link · Email».
// Presentation only: data in, callbacks out. The channel that fits the client's contacts is the primary
// one (#134), the others are secondary. Every promise is true: «Inviato» only after the user confirms an
// external share, «Email inviata» only when the provider accepted it.
import React, { useEffect, useImperativeHandle, useState } from 'react';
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
  blocked?: { message: string; onFix?: () => void; /** A moment's wait (autosave): read by screen readers, no box that comes and goes. */ quiet?: boolean };
  busy?: ShareChannel | null;
  hasClientPhone: boolean;
  hasClientEmail: boolean;
  onShare: (channel: ShareChannel) => Promise<ShareOutcome>;
  /** After an external channel: «Sì, l'ho mandato» → revision recorded and status Inviato. Resolves with what to say about the link. */
  onConfirmSent: (channel: ShareChannel) => void | Promise<ShareNotice | void>;
  /** «Ricordami di richiamare» offered after the confirmation (slot home-todo). */
  onRemindLater?: (days: 3 | 7) => void;
  /** Default: the best one for the contacts (`primaryChannel`). */
  primary?: ShareChannel;
  /** On phones the primary channel is the button of the fixed bar: here it shows on desktop only. */
  primaryInBar?: boolean;
  /** Asked inside the email channel while the client has no address. Absent: the address is added elsewhere. */
  emailForm?: React.ReactNode;
}

export interface QuoteShareBarHandle { share: (channel: ShareChannel) => void }

/** WhatsApp when there is a number, email when there is only an address; WhatsApp also with neither, since it lets choose the contact. */
export const primaryChannel = (hasClientPhone: boolean, hasClientEmail: boolean): ShareChannel => !hasClientPhone && hasClientEmail ? 'email' : 'whatsapp';

export type ShareNotice = { tone: 'ok' | 'info' | 'error'; text: string };
type Notice = ShareNotice & { retry?: ShareChannel } | null;

/** What the user reads once the server has answered about the link (services/outbox/shareOps). */
export function linkNotice(result: { state: 'active' } | { state: 'pending' } | { state: 'refused'; code: string }): ShareNotice {
  if (result.state === 'active') return { tone: 'ok', text: 'Link attivo: il cliente può aprirlo.' };
  if (result.state === 'pending') return { tone: 'info', text: 'Il link non è ancora attivo: si attiva quando la sincronizzazione è completa.' };
  if (result.code === 'MYLLO_OFFER_EXPIRED') return { tone: 'error', text: 'Il link non funziona: la validità dell’offerta è scaduta.' };
  return { tone: 'error', text: 'Il link non funziona e il cliente non può aprirlo. Ricarica la pagina, controlla il preventivo e manda un link nuovo.' };
}

export const CHANNEL_LABEL: Record<ShareChannel, string> = { whatsapp: 'Invia su WhatsApp', copy: 'Copia link', email: 'Invia per email' };
export const channelIcon = (channel: ShareChannel) => {
  const Icon = channel === 'whatsapp' ? MessageCircle : channel === 'copy' ? Link2 : Mail;
  return <Icon aria-hidden="true" size={18} />;
};

export const QuoteShareBar = React.forwardRef<QuoteShareBarHandle, QuoteShareBarProps>(({
  linkAvailable, online, blocked, busy = null, hasClientPhone, hasClientEmail, onShare, onConfirmSent, onRemindLater, primary, primaryInBar, emailForm,
}, ref) => {
  const [notice, setNotice] = useState<Notice>(null);
  const [confirming, setConfirming] = useState<ShareChannel | null>(null);
  const [remind, setRemind] = useState(false);
  const main = primary ?? primaryChannel(hasClientPhone, hasClientEmail);
  const others = (linkAvailable ? ['whatsapp', 'copy', 'email'] as const : ['whatsapp', 'email'] as const).filter(channel => channel !== main);
  const asksEmail = !hasClientEmail && Boolean(emailForm);
  const [emailOpen, setEmailOpen] = useState(false);
  useEffect(() => { if (hasClientEmail) setEmailOpen(false); }, [hasClientEmail]);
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

  useImperativeHandle(ref, () => ({ share: channel => void share(channel) }));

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
  if (!hasClientPhone) hints.push('Il cliente non ha un telefono: su WhatsApp scegli tu il contatto.');
  if (!hasClientEmail && !asksEmail) hints.push('Per l’email aggiungi l’indirizzo nella scheda del cliente.');
  if (!online) hints.push(linkAvailable ? 'Sei offline: puoi copiare il link, il cliente lo vedrà dopo la sincronizzazione.' : 'Sei offline: l’email partirà alla connessione.');

  return (
    <section aria-label="Invia il preventivo al cliente" className="grid gap-3">
      {blocked && (
        <div id="quote-share-blocked" role="status" className={blocked.quiet ? 'sr-only' : 'flex flex-wrap items-center gap-2 rounded-lg border border-warning bg-warning-surface px-3 py-2 text-sm text-ink'}>
          <span>{blocked.message}</span>
          {blocked.onFix && <Button variant="outline" onClick={blocked.onFix}>Correggi</Button>}
        </div>
      )}
      <div role="group" aria-label="Canali di invio" className="quote-channels">
        {[main, ...others].map(channel => {
          const isMain = channel === main;
          const opensForm = channel === 'email' && asksEmail;
          return (
            <Button key={channel} variant={isMain ? 'primary' : 'outline'} size="lg"
              className={isMain ? `quote-channels__main${primaryInBar ? ' quote-only-desktop' : ''}` : ''}
              // The address can be added while something else still has to be fixed.
              disabled={opensForm ? busy !== null : disabled} loading={busy === channel}
              aria-describedby={blocked && !opensForm ? 'quote-share-blocked' : undefined}
              aria-expanded={opensForm ? emailOpen : undefined} aria-controls={opensForm && emailOpen ? 'quote-share-email' : undefined}
              iconStart={channelIcon(channel)} data-channel={channel}
              onClick={() => { if (opensForm) setEmailOpen(value => !value); else void share(channel); }}>
              {CHANNEL_LABEL[channel]}
            </Button>
          );
        })}
      </div>
      {asksEmail && emailOpen && <div id="quote-share-email">{emailForm}</div>}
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
        title={remind ? 'Vuoi ricordarti di richiamare?' : linkAvailable ? 'Attivare il link per il cliente?' : 'L’hai mandato al cliente?'}
        description={remind ? 'Se il cliente non risponde, Myllo te lo ricorda.' : linkAvailable ? 'Il cliente può aprire il link solo dopo l’attivazione. Il preventivo passa a «Inviato».' : 'Il preventivo passa a «Inviato» solo se l’hai mandato davvero.'}
        footer={remind ? (
          <>
            <Button variant="ghost" onClick={closeDialog}>Non serve</Button>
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
});
QuoteShareBar.displayName = 'QuoteShareBar';

export default QuoteShareBar;
