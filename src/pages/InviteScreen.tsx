import React, { useCallback, useEffect, useState } from 'react';
import { BackLink } from '../components/BackLink';
import { Button, InlineStatus, Skeleton, TextField } from '../../components/ui';
import { useSession } from '../contexts/SessionContext';
import { inviteAvailability, ROLE_LABEL } from '../domain/members';
import { openWorkspace, refreshUntil } from '../hooks/useMembers';
import { clearInvite, pendingInvite, subscribeInvite } from '../services/inviteToken';
import { membersApi, toMembersError, type InvitePreview, type MembersErrorCode } from '../services/remote/members';
import { readWorkspaces } from '../services/workspace';
import { APP_VERSION } from '../utils/appVersion';
import '../styles/collaborators.css';

type State =
  | { name: 'loading' }
  | { name: 'missing' }
  | { name: 'update' }
  | { name: 'preview'; invite: InvitePreview }
  | { name: 'error'; code: MembersErrorCode; message: string };

const DEAD: Partial<Record<MembersErrorCode, string>> = {
  invite_not_found: 'Link non valido',
  invite_expired: 'Invito scaduto',
  invite_revoked: 'Invito revocato',
  invite_used: 'Invito già usato',
};
const STATUS_ERROR = { expired: 'invite_expired', revoked: 'invite_revoked', used: 'invite_used' } as const;

const failed = (error: unknown): State => {
  const known = toMembersError(error);
  return { name: 'error', code: known.code, message: known.message };
};

/** Accepting an invitation to an impresa (#55). The token stays in sessionStorage until used or dead. */
export const InviteScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { userId, session } = useSession();
  const [token, setToken] = useState(pendingInvite);
  const [state, setState] = useState<State>({ name: 'loading' });
  const [displayName, setDisplayName] = useState(() => (session?.user as { name?: string } | undefined)?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Another invitation link opened while this screen is up.
  useEffect(() => subscribeInvite(next => { if (next) setToken(next); }), []);

  const settle = useCallback((next: State) => {
    if (next.name === 'error' && DEAD[next.code]) clearInvite();
    setState(next);
  }, []);

  useEffect(() => {
    if (!token) { setState({ name: 'missing' }); return; }
    let current = true;
    setState({ name: 'loading' });
    setProblem('');
    void (async () => {
      let next: State;
      try {
        const availability = inviteAvailability(await membersApi.inviteFlag(), APP_VERSION);
        if (availability === 'update-required') next = { name: 'update' };
        else if (availability === 'off') next = failed({ message: 'myllo:invites_disabled' });
        else {
          const invite = await membersApi.previewInvite(token);
          next = invite.status === 'expired' || invite.status === 'revoked' || invite.status === 'used'
            ? failed({ message: `myllo:${STATUS_ERROR[invite.status]}` })
            : { name: 'preview', invite };
        }
      } catch (error) { next = failed(error); }
      if (current) settle(next);
    })();
    return () => { current = false; };
  }, [token, attempt, settle]);

  const enter = async (workspaceId: string) => {
    // The list on this device must know the impresa before it can be opened.
    await refreshUntil(userId!, ids => ids.includes(workspaceId));
    if (!readWorkspaces(userId!).memberships.some(m => m.workspaceId === workspaceId)) throw new Error('not listed');
    clearInvite();
    openWorkspace(userId!, workspaceId);
  };

  const accept = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !token) return;
    setBusy(true);
    setProblem('');
    try {
      const workspaceId = await membersApi.acceptInvite(token, displayName);
      clearInvite();
      try { await enter(workspaceId); }
      catch { setState({ name: 'error', code: 'unknown', message: 'Sei entrato nell’impresa. Ricarica Myllo per aprirla.' }); }
    } catch (error) {
      const next = failed(error);
      // A refusal that ends the invitation replaces the form; anything else can be retried.
      if (next.name === 'error' && DEAD[next.code]) settle(next);
      else if (next.name === 'error' && next.code === 'already_member') setAttempt(n => n + 1);
      else setProblem(next.name === 'error' ? next.message : '');
    } finally { setBusy(false); }
  };

  const open = async (workspaceId: string) => {
    setBusy(true);
    setProblem('');
    try { await enter(workspaceId); }
    catch { setProblem('Non riesco ad aprire l’impresa. Controlla la connessione e riprova.'); }
    finally { setBusy(false); }
  };

  const dismiss = () => { clearInvite(); onBack(); };
  const company = state.name === 'preview' ? state.invite.workspaceName || 'un’impresa' : '';
  const title = state.name === 'missing' ? 'Apri di nuovo il link dell’invito'
    : state.name === 'update' ? 'Aggiorna Myllo'
      : state.name === 'error' ? DEAD[state.code] ?? 'Invito'
        : state.name === 'preview' ? state.invite.status === 'already_member' ? `Fai già parte di «${company}»` : `Ti hanno invitato in «${company}»`
          : 'Invito';

  return (
    <div className="invite-screen">
      <BackLink label="Home" onClick={onBack} />
      <h1>{title}</h1>
      {state.name === 'loading' && <>
        <InlineStatus quiet>Controllo dell’invito…</InlineStatus>
        <Skeleton lines={3} />
      </>}
      {state.name === 'missing' && <>
        <p>Per sicurezza il link resta solo nella scheda in cui l’hai aperto. Torna al messaggio che hai ricevuto e toccalo un’altra volta.</p>
        <Button onClick={onBack}>Vai alla Home</Button>
      </>}
      {state.name === 'update' && <>
        <p>Per accettare questo invito serve una versione più recente.</p>
        <Button onClick={() => window.location.reload()}>Aggiorna ora</Button>
      </>}
      {state.name === 'error' && <>
        <InlineStatus tone={state.code === 'offline' ? 'offline' : 'warning'}>{state.message}</InlineStatus>
        {DEAD[state.code] && <p>Chiedi un nuovo link a chi ti ha invitato.</p>}
        <div className="invite-screen__actions">
          {(state.code === 'offline' || state.code === 'unknown') && token && pendingInvite() &&
            <Button onClick={() => setAttempt(n => n + 1)}>Riprova</Button>}
          <Button variant="outline" onClick={onBack}>Vai alla Home</Button>
        </div>
      </>}
      {state.name === 'preview' && state.invite.status === 'already_member' && <>
        <p>Non serve fare altro. L’invito resta valido per la persona a cui è destinato.</p>
        {problem && <InlineStatus tone="danger">{problem}</InlineStatus>}
        <div className="invite-screen__actions">
          <Button loading={busy} onClick={() => void open(state.invite.workspaceId)}>Apri l’impresa</Button>
          <Button variant="outline" onClick={dismiss}>Vai alla Home</Button>
        </div>
      </>}
      {state.name === 'preview' && state.invite.status === 'valid' && <>
        <p>Entri come <strong>{ROLE_LABEL[state.invite.role]}</strong>{state.invite.label ? <> (invito «{state.invite.label}»)</> : null}: vedrai clienti e preventivi dell’impresa e potrai lavorarci. I tuoi restano separati.</p>
        <form onSubmit={accept} noValidate>
          <TextField label="Il tuo nome" hint="Lo vedono le altre persone dell’impresa." maxLength={80} autoComplete="name"
            value={displayName} onChange={event => setDisplayName(event.target.value)} />
          {problem && <InlineStatus tone="danger">{problem}</InlineStatus>}
          <div className="invite-screen__actions">
            <Button type="submit" size="lg" loading={busy}>Entra nell’impresa</Button>
            <Button variant="ghost" size="lg" disabled={busy} onClick={dismiss}>Non ora</Button>
          </div>
        </form>
      </>}
    </div>
  );
};
