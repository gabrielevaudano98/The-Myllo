import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Link2, ChevronDown } from 'lucide-react';
import { Button, Card, InlineStatus } from '../../components/ui';
import { authClient as neonAuth } from '../services/auth';

type Session = {
  id: string;
  token: string;
  userAgent?: string | null;
  updatedAt?: Date | string;
};
type Account = { id: string; providerId: string };
type Result<T> = { data: T | null; error?: unknown };
type SessionApi = {
  getSession(): Promise<Result<{ session: { id: string; createdAt?: string | Date }; user: { emailVerified?: boolean } }>>;
  listSessions(): Promise<Result<Session[]>>;
  revokeSession(input: { token: string }): Promise<Result<unknown>>;
  revokeOtherSessions(): Promise<Result<unknown>>;
  listAccounts(): Promise<Result<Account[]>>;
  linkSocial(input: { provider: 'google'; callbackURL: string; errorCallbackURL: string }): Promise<Result<{ url?: string; redirect?: boolean }>>;
};

// These are Better Auth's managed session endpoints.
const auth = neonAuth as unknown as SessionApi;
const googleEnabled = (import.meta.env.VITE_AUTH_SOCIAL_PROVIDERS || '').split(',').some((value: string) => value.trim() === 'google');
function linkError(code?: string) {
  switch (code?.toLowerCase()) {
    case 'email_doesn\'t_match':
    case 'email_does_not_match': return 'Scegli l’account Google con lo stesso indirizzo email del tuo account Myllo.';
    case 'account_already_linked_to_different_user': return 'Questo account Google è già associato a un altro profilo. Contatta l’assistenza.';
    case 'access_denied': return 'Collegamento annullato. Puoi riprovare quando vuoi.';
    default: return 'Non è stato possibile collegare Google. Accedi di nuovo e riprova.';
  }
}
const names: Record<string, string> = {
  credential: 'Email e password',
  google: 'Google',
  apple: 'Apple',
  microsoft: 'Microsoft',
};
const dateFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' });

function deviceName(agent = '') {
  if (/iphone|ipad/i.test(agent)) return 'iPhone o iPad';
  if (/android/i.test(agent)) return 'Dispositivo Android';
  if (/windows/i.test(agent)) return 'Computer Windows';
  if (/macintosh/i.test(agent)) return 'Mac';
  return 'Altro browser';
}

function lastSeen(value?: Date | string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

export function AccountSecurity() {
  const returning = useRef(new URLSearchParams(location.search).get('auth') === 'link-google');
  const callbackError = useRef(new URLSearchParams(location.search).get('error'));
  const [open, setOpen] = useState(returning.current);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [current, setCurrent] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<Session | 'others' | null>(null);
  const pending = useRef(false);

  async function load() {
    const [active, list, providers] = await Promise.allSettled([
      auth.getSession(), auth.listSessions(), auth.listAccounts(),
    ]);
    const activeId = active.status === 'fulfilled' && !active.value.error
      ? active.value.data?.session?.id : undefined;
    setCurrent(activeId);
    setVerified(active.status === 'fulfilled' && !active.value.error ? active.value.data?.user?.emailVerified === true : null);
    setSessions(activeId && list.status === 'fulfilled' && !list.value.error ? list.value.data : null);
    const linked = providers.status === 'fulfilled' && !providers.value.error ? providers.value.data : null;
    setAccounts(linked);
    if (returning.current) {
      returning.current = false;
      setMessage(callbackError.current ? linkError(callbackError.current) :
        linked?.some(account => account.providerId === 'google') ? 'Google collegato. Ora puoi accedere con Google.' :
        'Il collegamento non è stato confermato. Aggiorna l’elenco e riprova.');
      history.replaceState(null, '', location.pathname);
    }
    return linked;
  }

  async function refresh() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      await load();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (open) void refresh();
  }, [open]);

  async function linkGoogle() {
    if (pending.current || !googleEnabled || !accounts || accounts.some(account => account.providerId === 'google')) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const session = await auth.getSession();
      if (session.error || !session.data?.session?.id || session.data.session.id !== current) {
        setMessage('Sessione non disponibile. Accedi di nuovo e riprova.'); return;
      }
      if (!session.data.user.emailVerified) {
        setMessage('Prima di collegare Google, esci e accedi con email e password per verificare l’indirizzo.'); return;
      }
      const createdAt = session.data.session.createdAt;
      const created = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt || 0).getTime();
      if (!Number.isFinite(created) || Date.now() - created > 15 * 60_000) {
        setMessage('Per sicurezza, esci e accedi nuovamente prima di collegare Google.'); return;
      }
      const landing = new URL('/?auth=link-google', location.origin).href;
      const result = await Promise.race([
        auth.linkSocial({ provider: 'google', callbackURL: landing, errorCallbackURL: landing }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('LINK_TIMEOUT')), 20000); }),
      ]);
      if (result.error) {
        setMessage(linkError((result.error as { code?: string })?.code)); return;
      }
      const linked = await load();
      setMessage(linked?.some(account => account.providerId === 'google') ? 'Google collegato. Ora puoi accedere con Google.' : 'Completa l’autorizzazione nel browser. Puoi aggiornare l’elenco per controllare il collegamento.');
    } catch {
      setMessage('Non è stato possibile collegare Google. Controlla la connessione e riprova.');
    } finally {
      clearTimeout(timer);
      pending.current = false;
      setBusy(false);
    }
  }

  async function revoke() {
    if (!current || !confirmation || pending.current) return;
    if (confirmation !== 'others' && confirmation.id === current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = confirmation === 'others'
        ? await auth.revokeOtherSessions()
        : await auth.revokeSession({ token: confirmation.token });
      if (result.error) throw new Error('Revoca rifiutata');
      setConfirmation(null);
      setMessage('Accesso revocato.');
      await load();
    } catch {
      setMessage('Impossibile revocare l’accesso. Riprova.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Card as="section" id="security-card" aria-labelledby="security-title">
      <button type="button" className="settings-row w-full text-left" data-nowrap aria-expanded={open} aria-controls="security-body" onClick={() => setOpen(value => !value)}
        style={{ minHeight: 'var(--size-target)' }}>
        <span className="flex items-center gap-3">
          <ShieldCheck size={20} aria-hidden="true" />
          <span>
            <span id="security-title" className="ui-card__title block">Sicurezza dell’account</span>
            <span className="settings-muted block">Accessi collegati e dispositivi connessi</span>
          </span>
        </span>
        <ChevronDown size={20} aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && <div id="security-body" className="settings-stack" style={{ marginBlockStart: 'var(--space-4)' }}>
        <h3 className="settings-subtitle">Metodi di accesso collegati</h3>
        {accounts
          ? <ul className="settings-list">{accounts.map(account => <li key={account.id}>{names[account.providerId] ?? 'Altro metodo'}</li>)}</ul>
          : <p className="settings-muted">{busy ? 'Caricamento…' : 'Metodi di accesso non disponibili.'}</p>}
        {googleEnabled && accounts && !accounts.some(account => account.providerId === 'google') && <div className="settings-stack">
          <p className="settings-muted">Collega Google con lo stesso indirizzo email per accedere al tuo archivio anche senza password.</p>
          {verified === false ? <InlineStatus tone="warning">Verifica prima l’indirizzo email accedendo con email e password.</InlineStatus> :
            <div><Button variant="outline" disabled={busy || verified !== true || !current} onClick={() => void linkGoogle()} iconStart={<Link2 size={17} aria-hidden="true"/>}>Collega Google</Button></div>}
        </div>}
        <h3 className="settings-subtitle">Dispositivi connessi</h3>
        {sessions
          ? <ul className="settings-list">
            {sessions.map(session => <li key={session.id}>
              <div>{deviceName(session.userAgent ?? '')}
                {session.id === current && <span className="settings-muted"> · Questo dispositivo</span>}
                <p className="settings-muted">{lastSeen(session.updatedAt)}</p>
              </div>
              {session.id !== current &&
                <Button variant="ghost" disabled={busy} onClick={() => setConfirmation(session)}>Revoca accesso</Button>}
            </li>)}
          </ul>
          : <p className="settings-muted">{busy ? 'Caricamento…' : 'Non riesco a leggere le sessioni. Verifica la connessione e riprova.'}</p>}
        <div className="module-actions" style={{ justifyContent: 'flex-start' }}>
          {!busy && <Button variant="outline" onClick={() => void refresh()}>Aggiorna elenco</Button>}
          {sessions?.some(session => session.id !== current) &&
            <Button variant="outline" disabled={busy} onClick={() => setConfirmation('others')}>Esci dagli altri dispositivi</Button>}
        </div>
        {confirmation && <InlineStatus tone="warning" title={confirmation === 'others' ? 'Revocare tutti gli altri accessi?' : 'Revocare l’accesso a questo dispositivo?'}
          action={<span className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</Button>
            <Button variant="danger" disabled={busy} onClick={() => void revoke()}>Conferma revoca</Button>
          </span>}>Chi usa quel dispositivo dovrà accedere di nuovo.</InlineStatus>}
        <p aria-live="polite" className="settings-muted">{message}</p>
      </div>}
    </Card>
  );
}
