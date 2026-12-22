import React, { useState } from 'react';
import { Copy, Mail, MessageCircle, UserPlus } from 'lucide-react';
import { Button, Dialog, InlineStatus, Menu, TextField, type MenuItem } from '../../components/ui';
import {
  canInvite, canLeave, memberActions, memberName, ROLE_LABEL, sectionMode,
  type InviteView, type MemberRole, type MemberView,
} from '../domain/members';
import '../styles/collaborators.css';

export type ShareChannel = 'whatsapp' | 'copy' | 'email';

export interface CollaboratorsSectionProps {
  /** false = invitations are off (server flag or minimum version). */
  available: boolean;
  myRole: MemberRole;
  companyName: string;
  /** null = not available (server without 0004, or not read yet): nothing is rendered. */
  members: MemberView[] | null;
  invites: InviteView[];
  onCreateInvite: (label: string) => Promise<{ url: string } | { error: string }>;
  /** false = the link could not be copied: it stays on screen to copy by hand. */
  onShareInvite: (url: string, channel: ShareChannel) => Promise<boolean> | boolean;
  onRevokeInvite: (id: string) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  onChangeRole: (userId: string, role: MemberRole) => Promise<void>;
  onLeave?: () => Promise<void>;
}

type Ask =
  | { kind: 'remove'; member: MemberView }
  | { kind: 'role'; member: MemberView; role: MemberRole }
  | { kind: 'leave' };

const day = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
};
const message = (error: unknown) => error instanceof Error ? error.message : 'Operazione non riuscita. Riprova tra poco.';

export function CollaboratorsSection(props: CollaboratorsSectionProps) {
  const { available, myRole, companyName, members, invites } = props;
  const [inviting, setInviting] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const mode = sectionMode({ available, myRole, members, invites });
  if (mode === 'hidden' || !members) return null;

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try { await action(); setAsk(null); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(''); }
  };
  const open = (next: Ask) => { setError(''); setAsk(next); };
  const inviteButton = canInvite(available, myRole) && (
    <Button variant="outline" iconStart={<UserPlus size={18} aria-hidden="true" />} onClick={() => setInviting(true)}>
      {mode === 'entry' ? 'Invita' : 'Invita un collaboratore'}
    </Button>
  );

  const items = (member: MemberView): MenuItem[] => {
    const can = memberActions(myRole, member, members);
    return [
      ...(can.makeOwner ? [{ id: 'owner', label: 'Rendi Titolare', onSelect: () => open({ kind: 'role', member, role: 'owner' }) }] : []),
      ...(can.makeMember ? [{ id: 'member', label: 'Rendi Collaboratore', onSelect: () => open({ kind: 'role', member, role: 'member' }) }] : []),
      ...(can.remove ? [{ id: 'remove', label: 'Togli accesso', tone: 'danger' as const, separated: true, onSelect: () => open({ kind: 'remove', member }) }] : []),
    ];
  };

  const name = ask && ask.kind !== 'leave' ? memberName(ask.member) : '';
  const confirm = !ask ? null : ask.kind === 'remove' ? {
    title: `Togliere l’accesso a ${name}?`,
    text: 'L’accesso ai dati si chiude subito; la sessione sul suo dispositivo si chiude alla prossima connessione. Le modifiche che non ha ancora sincronizzato andranno perse. I preventivi che ha creato restano all’impresa.',
    label: 'Togli accesso', danger: true, action: () => props.onRemoveMember(ask.member.userId),
  } : ask.kind === 'role' ? {
    title: ask.role === 'owner' ? `Rendere ${name} Titolare?` : `Rendere ${name} Collaboratore?`,
    text: ask.role === 'owner'
      ? 'Potrà cambiare le impostazioni dell’impresa, invitare e togliere l’accesso alle persone, eliminare in modo definitivo.'
      : 'Continuerà a lavorare su clienti e preventivi, ma non potrà cambiare impostazioni e collaboratori.',
    label: 'Cambia ruolo', danger: false, action: () => props.onChangeRole(ask.member.userId, ask.role),
  } : {
    title: companyName ? `Uscire da «${companyName}»?` : 'Uscire dall’impresa?',
    text: 'Non vedrai più i suoi clienti e preventivi. Le modifiche non ancora sincronizzate andranno perse.',
    label: 'Esci dall’impresa', danger: true, action: () => props.onLeave!(),
  };

  return (
    <section className="collaborators" aria-labelledby="collaborators-title">
      {mode === 'entry' ? (
        <div className="collaborators__entry">
          <h3 id="collaborators-title">Lavori con altre persone? Invita un collaboratore</h3>
          {inviteButton}
        </div>
      ) : (
        <>
          <h3 id="collaborators-title">Collaboratori</h3>
          <ul className="collaborators__list">
            {members.map(member => {
              const actions = items(member);
              return (
                <li key={member.userId}>
                  <span className="collaborators__who">
                    <strong>{memberName(member)}{member.isMe && member.displayName ? ' (tu)' : ''}</strong>
                    <span>{ROLE_LABEL[member.role]}</span>
                  </span>
                  {actions.length > 0 && <Menu label={`Azioni per ${memberName(member)}`} items={actions} />}
                </li>
              );
            })}
          </ul>
          {invites.length > 0 && myRole === 'owner' && (
            <>
              <h4>Inviti in attesa</h4>
              <ul className="collaborators__list">
                {invites.map(invite => (
                  <li key={invite.id}>
                    <span className="collaborators__who">
                      <strong>{invite.label || 'Invito senza nome'}</strong>
                      <span>Scade il {day(invite.expiresAt)}</span>
                    </span>
                    <Button variant="ghost" loading={busy === invite.id} aria-label={`Revoca l’invito ${invite.label || 'senza nome'}`}
                      onClick={() => void run(invite.id, () => props.onRevokeInvite(invite.id))}>Revoca</Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && !ask && <InlineStatus tone="danger">{error}</InlineStatus>}
          <div className="collaborators__actions">
            {inviteButton}
            {props.onLeave && canLeave(members) && <Button variant="danger" onClick={() => open({ kind: 'leave' })}>Esci dall’impresa</Button>}
          </div>
        </>
      )}

      {inviting && <InviteDialog onClose={() => setInviting(false)} onCreate={props.onCreateInvite} onShare={props.onShareInvite} />}

      {confirm && (
        <Dialog open role="alertdialog" title={confirm.title} description={confirm.text} dismissible={!busy} onClose={() => setAsk(null)}
          footer={<>
            <Button variant="outline" data-autofocus disabled={!!busy} onClick={() => setAsk(null)}>Annulla</Button>
            <Button variant={confirm.danger ? 'danger-solid' : 'primary'} loading={busy === 'confirm'}
              onClick={() => void run('confirm', confirm.action)}>{confirm.label}</Button>
          </>}>
          {error ? <InlineStatus tone="danger">{error}</InlineStatus> : null}
        </Dialog>
      )}
    </section>
  );
}

function InviteDialog({ onClose, onCreate, onShare }: {
  onClose: () => void;
  onCreate: CollaboratorsSectionProps['onCreateInvite'];
  onShare: CollaboratorsSectionProps['onShareInvite'];
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await onCreate(label.trim());
    setBusy(false);
    if ('url' in result) setUrl(result.url); else setError(result.error);
  };
  const share = async (channel: ShareChannel) => {
    const done = await onShare(url, channel);
    if (channel === 'copy') setCopied(done);
  };

  return (
    <Dialog open variant="sheet" title="Invita un collaboratore" dismissible={!busy} onClose={onClose}
      footer={url ? <Button variant="outline" onClick={onClose}>Fatto</Button> : undefined}>
      {!url ? (
        <form className="collaborators__form" onSubmit={create} noValidate>
          <TextField label="Per chi è l’invito" optional hint="Per riconoscerlo, per esempio «Laura ufficio»." maxLength={80}
            value={label} onChange={event => setLabel(event.target.value)} autoComplete="off" />
          <p>La persona potrà creare e modificare clienti e preventivi e inviarli. Non può cambiare le impostazioni né invitare altri.</p>
          {error && <InlineStatus tone="danger">{error}</InlineStatus>}
          <Button type="submit" size="lg" fullWidth loading={busy}>Crea il link di invito</Button>
        </form>
      ) : (
        <div className="collaborators__form">
          <InlineStatus tone="warning" live="off">Mandalo solo alla persona che vuoi invitare: chi lo apre per primo entra. Scade tra 7 giorni.</InlineStatus>
          <TextField label="Link di invito" readOnly value={url} onFocus={event => event.currentTarget.select()} />
          <div className="collaborators__share">
            <Button variant="outline" data-autofocus iconStart={<MessageCircle size={18} aria-hidden="true" />} onClick={() => void share('whatsapp')}>WhatsApp</Button>
            <Button variant="outline" iconStart={<Copy size={18} aria-hidden="true" />} onClick={() => void share('copy')}>Copia link</Button>
            <Button variant="outline" iconStart={<Mail size={18} aria-hidden="true" />} onClick={() => void share('email')}>Email</Button>
          </div>
          <p role="status">{copied === true ? 'Link copiato.' : copied === false ? 'Non riesco a copiare: seleziona il link e copialo a mano.' : ''}</p>
          <p className="collaborators__hint">Il link si vede solo adesso. Se lo perdi, revocalo e creane un altro.</p>
        </div>
      )}
    </Dialog>
  );
}
