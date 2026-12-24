import React, { useState } from 'react';
import { Copy, Mail, MessageCircle, UserPlus } from 'lucide-react';
import { Button, Card, Dialog, InlineStatus, Menu, TextField, type MenuItem } from '../../components/ui';
import {
  canInvite, canLeave, memberActions, memberName, ROLE_ABILITIES, ROLE_LABEL,
  type InviteAvailability, type InviteView, type MemberRole, type MembersStatus, type MemberView,
} from '../domain/members';
import '../styles/collaborators.css';

export type ShareChannel = 'whatsapp' | 'copy' | 'email';

export interface CollaboratorsSectionProps {
  status: MembersStatus;
  /** Server flag and minimum version. */
  inviting: InviteAvailability;
  myRole: MemberRole;
  companyName: string;
  /** null = not read yet, or not readable: `status` says which. */
  members: MemberView[] | null;
  invites: InviteView[];
  onCreateInvite: (label: string) => Promise<{ url: string } | { error: string }>;
  /** false = the link could not be copied: it stays on screen to copy by hand. */
  onShareInvite: (url: string, channel: ShareChannel) => Promise<boolean> | boolean;
  onRevokeInvite: (id: string) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  onChangeRole: (userId: string, role: MemberRole) => Promise<void>;
  onLeave?: () => Promise<void>;
  onRetry: () => void;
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

const STEPS = [
  'Crei un link di invito, senza scegliere password per nessuno.',
  'Lo mandi con WhatsApp, email o come preferisci. Vale 7 giorni, per una persona.',
  'Chi lo apre accede a Myllo e trova i tuoi clienti e preventivi.',
];

/** Content of the page «Collaboratori» (#55, #209): people, pending invitations, roles. */
export function CollaboratorsSection(props: CollaboratorsSectionProps) {
  const { status, inviting: availability, myRole, companyName, members, invites } = props;
  const [inviting, setInviting] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  if (!members) return (
    <Card>
      {status === 'failed'
        ? <InlineStatus tone="warning" title="Non riesco a leggere i collaboratori" action={<Button variant="outline" onClick={props.onRetry}>Riprova</Button>}>Serve la connessione a Internet.</InlineStatus>
        : status === 'unavailable' ? <InlineStatus tone="info">Questa funzione non è ancora disponibile per il tuo account.</InlineStatus>
        : <InlineStatus tone="info" quiet live="polite">Carico i collaboratori…</InlineStatus>}
    </Card>
  );

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try { await action(); setAsk(null); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(''); }
  };
  const open = (next: Ask) => { setError(''); setAsk(next); };
  const alone = members.length < 2;
  const inviteButton = canInvite(availability, myRole) && (
    <Button iconStart={<UserPlus size={18} aria-hidden="true" />} onClick={() => setInviting(true)}>Invita un collaboratore</Button>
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
    <div className="collaborators">
      <Card title={alone ? 'Per ora lavori solo tu' : `${members.length} persone`} actions={inviteButton || undefined}>
        <ul className="collaborators__list" aria-label="Persone">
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
        {!inviteButton && (
          <p className="collaborators__hint">{myRole !== 'owner' ? 'Solo il Titolare può invitare altre persone.'
            : availability === 'update-required' ? 'Per invitare qualcuno aggiorna Myllo all’ultima versione.' : 'Gli inviti non sono attivi in questo momento.'}</p>
        )}
        {error && !ask && <InlineStatus tone="danger">{error}</InlineStatus>}
      </Card>

      {invites.length > 0 && myRole === 'owner' && (
        <Card title="Inviti in attesa" description="Se il link è andato perso, revocalo e creane uno nuovo.">
          <ul className="collaborators__list" aria-label="Inviti in attesa">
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
        </Card>
      )}

      {alone && inviteButton && !invites.length && (
        <Card title="Come funziona l’invito">
          <ol className="collaborators__steps">{STEPS.map(step => <li key={step}>{step}</li>)}</ol>
        </Card>
      )}

      <Card title="Cosa può fare ogni persona">
        <dl className="collaborators__roles">
          {(['owner', 'member'] as const).map(role => <div key={role}><dt>{ROLE_LABEL[role]}</dt><dd>{ROLE_ABILITIES[role]}</dd></div>)}
        </dl>
      </Card>

      {props.onLeave && canLeave(members) && (
        <Card title="Lasciare l’impresa" description="Non vedrai più i suoi clienti e preventivi."
          actions={<Button variant="danger" onClick={() => open({ kind: 'leave' })}>Esci dall’impresa</Button>} />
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
    </div>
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
