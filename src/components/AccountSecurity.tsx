import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Link2, ChevronDown } from 'lucide-react';
import { Button, Card, InlineStatus } from '../../components/ui';
import { authClient as neonAuth } from '../services/auth';
import { useSession } from '../contexts/SessionContext';

type Session = {
  id: string;
  userId: string;
  token: string;
  userAgent?: string | null;
  updatedAt?: Date | string;
};
type Account = { id: string; userId: string; providerId: string };
type Result<T> = { data: T | null; error?: unknown };
type FetchOptions = { signal: AbortSignal; headers: Record<string, string> };
// @neon/auth 0.9.0's local adapter bypasses its own cache and deduplication
// with X-Force-Fetch, stripping the header before the network request.
const freshFetch = (signal: AbortSignal): FetchOptions => ({ signal, headers: { 'X-Force-Fetch': 'true' } });
type ReadOptions = { fetchOptions: FetchOptions };
type Identity = { session: { id: string; userId?: string; createdAt?: string | Date }; user: { id: string; emailVerified?: boolean } };
export type SessionApi = {
  getSession(options: ReadOptions & { query: { disableCookieCache: true } }): Promise<Result<Identity>>;
  listSessions(options: ReadOptions): Promise<Result<Session[]>>;
  revokeSession(input: { token: string }, options: FetchOptions): Promise<Result<unknown>>;
  revokeOtherSessions(options: ReadOptions): Promise<Result<unknown>>;
  listAccounts(options: ReadOptions): Promise<Result<Account[]>>;
  linkSocial(input: { provider: 'google'; callbackURL: string; errorCallbackURL: string; disableRedirect: true }, options: FetchOptions): Promise<Result<{ url?: string; redirect?: boolean }>>;
};

// Native Better Auth session endpoints; managed server enforcement is a separate gate.
const auth: SessionApi = neonAuth;
const googleConfigured = (import.meta.env.VITE_AUTH_SOCIAL_PROVIDERS || '').split(',').some((value: string) => value.trim() === 'google');
const DEADLINE = 20_000;
const RECENT_SESSION = 15 * 60_000;
const messages = {
  identity: 'La sessione non corrisponde più a questo account. Accedi di nuovo e riprova.',
  verified: 'Verifica prima l’indirizzo email accedendo con email e password.',
  recent: 'Per sicurezza, esci e accedi di nuovo prima di modificare gli accessi.',
  timeout: 'La richiesta ha impiegato troppo tempo. Aggiorna l’elenco per verificare l’esito prima di riprovare.',
  unavailable: 'Non riesco a verificare gli accessi. Controlla la connessione e aggiorna l’elenco.',
  revoke: 'Non riesco a confermare la revoca. Aggiorna l’elenco prima di riprovare.',
  link: 'Non riesco a confermare il collegamento. Aggiorna l’elenco prima di riprovare.',
};
class SecurityFailure extends Error {}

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
  if (!value) return 'Ultima attività non disponibile';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Ultima attività non disponibile' : 'Ultima attività: ' + dateFormat.format(date);
}

/** Neon Auth returns its own hosted init URL (which then redirects to the provider) when disableRedirect is set. */
const neonSocialInit = (url: URL) => {
  try {
    const auth = new URL(import.meta.env.VITE_NEON_AUTH_URL as string);
    return url.origin === auth.origin && url.pathname === auth.pathname.replace(/\/$/, '') + '/sign-in/social/init';
  } catch { return false; }
};
function googleAuthorizationUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return !url.username && !url.password && (url.origin === 'https://accounts.google.com' || (url.protocol === 'https:' && neonSocialInit(url))) ? url : null;
  } catch { return null; }
}

export function AccountSecurity() {
  const { userId, session } = useSession();
  const sessionId = session?.session.id;
  if (!userId || !sessionId) return null;
  // Discard sensitive lists/confirmation when the workspace identity changes.
  return <AccountSecurityPanel key={`${userId}:${sessionId}`} api={auth} userId={userId} sessionId={sessionId} googleEnabled={googleConfigured}/>;
}

type Snapshot = { verified: boolean; sessions: Session[]; accounts: Account[] };
export function AccountSecurityPanel({ api, userId, sessionId, googleEnabled }: {
  api: SessionApi; userId: string; sessionId: string; googleEnabled: boolean;
}) {
  const returning = useRef(new URLSearchParams(location.search).get('auth') === 'link-google');
  const callbackError = useRef(new URLSearchParams(location.search).get('error'));
  const [open, setOpen] = useState(returning.current);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<string | 'others' | null>(null);
  const pending = useRef<AbortController | null>(null);

  function assertActive(signal: AbortSignal) {
    if (signal.aborted || pending.current?.signal !== signal) throw new SecurityFailure(messages.unavailable);
  }

  async function identity(signal: AbortSignal, requireRecent = false) {
    const result = await api.getSession({ query: { disableCookieCache: true }, fetchOptions: freshFetch(signal) });
    assertActive(signal);
    const active = result.data;
    if (result.error || !active || active.session?.id !== sessionId || active.user?.id !== userId ||
      (active.session.userId !== undefined && active.session.userId !== userId)) throw new SecurityFailure(messages.identity);
    if (requireRecent) {
      if (active.user.emailVerified !== true) throw new SecurityFailure(messages.verified);
      const created = new Date(active.session.createdAt || 0).getTime();
      const age = Date.now() - created;
      if (!Number.isFinite(age) || age < 0 || age > RECENT_SESSION) throw new SecurityFailure(messages.recent);
    }
    return active;
  }

  async function load(signal: AbortSignal, sensitive = false): Promise<Snapshot> {
    // Check both before and after the batch so an account/session switch during
    // remote reads cannot expose another user's methods or device list.
    await identity(signal, sensitive);
    const [list, providers] = await Promise.all([
      api.listSessions({ fetchOptions: freshFetch(signal) }), api.listAccounts({ fetchOptions: freshFetch(signal) }),
    ]);
    assertActive(signal);
    const active = await identity(signal, sensitive);
    if (list.error || providers.error || !Array.isArray(list.data) || !Array.isArray(providers.data) ||
      !list.data.some(item => item.id === sessionId) || !list.data.every(item => item.userId === userId) ||
      !providers.data.every(account => account.userId === userId)) throw new SecurityFailure(messages.unavailable);
    return { verified: active.user.emailVerified === true, sessions: list.data, accounts: providers.data };
  }

  async function run(task: (signal: AbortSignal) => Promise<void>, fallback = messages.unavailable) {
    if (pending.current) return;
    const attempt = new AbortController();
    pending.current = attempt;
    setBusy(true);
    setMessage('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      await Promise.race([task(attempt.signal), new Promise<never>((_, reject) => {
        onAbort = () => reject(new SecurityFailure(messages.unavailable));
        attempt.signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => reject(new SecurityFailure(messages.timeout)), DEADLINE);
      })]);
    } catch (error) {
      if (pending.current !== attempt) return;
      attempt.abort();
      setSnapshot(null);
      setConfirmation(null);
      setMessage(error instanceof SecurityFailure ? error.message : fallback);
    } finally {
      clearTimeout(timer);
      if (onAbort) attempt.signal.removeEventListener('abort', onAbort);
      if (pending.current === attempt) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function refresh() {
    setConfirmation(null);
    return run(async signal => {
      const data = await load(signal);
      assertActive(signal);
      setSnapshot(data);
      if (returning.current) {
        returning.current = false;
        setMessage(callbackError.current ? linkError(callbackError.current) :
          data.accounts.some(account => account.providerId === 'google') ? 'Google risulta collegato all’account corrente.' :
          'Il collegamento non è stato confermato. Aggiorna l’elenco e riprova.');
        history.replaceState(null, '', location.pathname);
      }
    });
  }

  useEffect(() => {
    if (open) void refresh();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [open, api, userId, sessionId]);

  function linkGoogle() {
    if (!googleEnabled || !snapshot || snapshot.accounts.some(account => account.providerId === 'google')) return;
    return run(async signal => {
      const before = await load(signal, true);
      if (before.accounts.some(account => account.providerId === 'google')) {
        setSnapshot(before);
        setMessage('Google risulta già collegato.');
        return;
      }
      assertActive(signal);
      const landing = new URL('/?auth=link-google', location.origin).href;
      const result = await api.linkSocial({ provider: 'google', callbackURL: landing, errorCallbackURL: landing, disableRedirect: true }, freshFetch(signal));
      assertActive(signal);
      if (result.error) throw new SecurityFailure(linkError((result.error as { code?: string })?.code));
      if (result.data?.url) {
        const authorization = googleAuthorizationUrl(result.data.url);
        if (!authorization) throw new SecurityFailure(messages.link);
        await identity(signal, true);
        assertActive(signal);
        location.assign(authorization.href);
        return;
      }
      const after = await load(signal);
      assertActive(signal);
      setSnapshot(after);
      setMessage(after.accounts.some(account => account.providerId === 'google')
        ? 'Google collegato. Ora puoi accedere con Google.' : messages.link);
    }, messages.link);
  }

  function revoke() {
    const selected = confirmation;
    if (!selected || selected === sessionId || !snapshot) return;
    return run(async signal => {
      const before = await load(signal, true);
      assertActive(signal);
      const target = before.sessions.find(item => item.id === selected && item.id !== sessionId);
      if (selected !== 'others' && !target?.token) {
        setSnapshot(before);
        setConfirmation(null);
        setMessage('Questo accesso non è più presente. Seleziona un dispositivo dall’elenco aggiornato.');
        return;
      }
      const result = selected === 'others' ? await api.revokeOtherSessions({ fetchOptions: freshFetch(signal) })
        : await api.revokeSession({ token: target!.token }, freshFetch(signal));
      assertActive(signal);
      if (result.error || (result.data as { status?: boolean } | null)?.status !== true) throw new SecurityFailure(messages.revoke);
      const after = await load(signal);
      assertActive(signal);
      setSnapshot(after);
      setConfirmation(null);
      const remains = after.sessions.some(item => selected === 'others' ? item.id !== sessionId : item.id === selected);
      setMessage(remains ? messages.revoke : 'Accesso revocato.');
    }, messages.revoke);
  }

  return (
    <Card as="section" id="security-card" aria-labelledby="security-title">
      <button type="button" className="settings-row w-full text-left" data-nowrap aria-expanded={open} aria-controls="security-body"
        onClick={() => {
          if (open) {
            pending.current?.abort(); pending.current = null;
            setSnapshot(null); setConfirmation(null); setMessage(''); setBusy(false);
          }
          setOpen(value => !value);
        }}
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
      {open && <div id="security-body" className="settings-stack" style={{ marginBlockStart: 'var(--space-4)' }} aria-busy={busy}>
        <h3 className="settings-subtitle">Metodi di accesso collegati</h3>
        {snapshot
          ? <><ul className="settings-list">{snapshot.accounts.map(account => <li key={account.id}>{names[account.providerId] ?? 'Altro metodo'}</li>)}</ul>
            <p className="settings-muted">La rimozione dei metodi di accesso non è disponibile.</p></>
          : <p className="settings-muted">{busy ? 'Caricamento…' : 'Metodi di accesso non disponibili.'}</p>}
        {googleEnabled && snapshot && !snapshot.accounts.some(account => account.providerId === 'google') && <div className="settings-stack">
          <p className="settings-muted">Collega Google con lo stesso indirizzo email per accedere al tuo archivio anche senza password.</p>
          {!snapshot.verified ? <InlineStatus tone="warning">{messages.verified}</InlineStatus> :
            <div><Button variant="outline" disabled={busy} onClick={() => void linkGoogle()} iconStart={<Link2 size={17} aria-hidden="true"/>}>Collega Google</Button></div>}
        </div>}
        <h3 className="settings-subtitle">Dispositivi connessi</h3>
        {snapshot
          ? <ul className="settings-list">
            {snapshot.sessions.map(session => <li key={session.id}>
              <div>{deviceName(session.userAgent ?? '')}
                {session.id === sessionId && <span className="settings-muted"> · <span>Questo dispositivo</span></span>}
                <p className="settings-muted">{lastSeen(session.updatedAt)}</p>
              </div>
              {session.id !== sessionId &&
                <Button variant="ghost" disabled={busy || !snapshot.verified} onClick={() => setConfirmation(session.id)}>Revoca accesso</Button>}
            </li>)}
          </ul>
          : <p className="settings-muted">{busy ? 'Caricamento…' : 'Non riesco a leggere le sessioni. Verifica la connessione e riprova.'}</p>}
        <div className="module-actions" style={{ justifyContent: 'flex-start' }}>
          {!busy && <Button variant="outline" onClick={() => void refresh()}>Aggiorna elenco</Button>}
          {snapshot?.sessions.some(session => session.id !== sessionId) &&
            <Button variant="outline" disabled={busy || !snapshot.verified} onClick={() => setConfirmation('others')}>Esci dagli altri dispositivi</Button>}
        </div>
        {snapshot && !snapshot.verified && <p className="settings-muted">Verifica prima l’indirizzo email per modificare gli accessi.</p>}
        {confirmation && <InlineStatus tone="warning" title={confirmation === 'others' ? 'Revocare tutti gli altri accessi?' : 'Revocare l’accesso a questo dispositivo?'}
          action={<span className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</Button>
            <Button variant="danger" disabled={busy} onClick={() => void revoke()}>Conferma revoca</Button>
          </span>}>Chi usa quel dispositivo dovrà accedere di nuovo.</InlineStatus>}
        <p role="status" aria-live="polite" className="settings-muted">{message}</p>
      </div>}
    </Card>
  );
}
