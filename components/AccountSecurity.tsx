import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Link2 } from 'lucide-react';
import { neonAuth } from '../src/integrations/neon/client';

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
    <details open={open} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-5"
      onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        <ShieldCheck className="mr-2 inline" size={18} /> Sicurezza dell’account
      </summary>
      {open && <div className="mt-4 space-y-4">
        <h3 className="font-semibold">Metodi di accesso collegati</h3>
        {accounts
          ? <ul>{accounts.map(account => <li key={account.id}>{names[account.providerId] ?? 'Altro metodo'}</li>)}</ul>
          : <p>{busy ? 'Caricamento…' : 'Metodi di accesso non disponibili.'}</p>}
        {googleEnabled && accounts && !accounts.some(account => account.providerId === 'google') && <div className="rounded-xl border border-slate-200 dark:border-slate-600 p-3 space-y-2">
          <p className="text-sm">Collega Google con lo stesso indirizzo email per accedere al tuo archivio anche senza password.</p>
          {verified === false ? <p className="text-sm text-amber-800 dark:text-amber-300">Verifica prima l’indirizzo email accedendo con email e password.</p> :
            <button type="button" className="action" disabled={busy || verified !== true || !current} onClick={() => void linkGoogle()}>
              <Link2 size={17} aria-hidden="true"/> Collega Google
            </button>}
        </div>}
        <h3 className="font-semibold">Dispositivi connessi</h3>
        {sessions
          ? <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {sessions.map(session => <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>{deviceName(session.userAgent ?? '')}
                {session.id === current && <span className="ml-2 text-sm">Questo dispositivo</span>}
                <p className="text-sm">{lastSeen(session.updatedAt)}</p>
              </div>
              {session.id !== current &&
                <button className="quiet" disabled={busy} onClick={() => setConfirmation(session)}>Revoca accesso</button>}
            </li>)}
          </ul>
          : <p>{busy ? 'Caricamento…' : 'Non riesco a leggere le sessioni. Verifica la connessione e riprova.'}</p>}
        {!busy && <button className="quiet" onClick={() => void refresh()}>Aggiorna elenco</button>}
        {sessions?.some(session => session.id !== current) &&
          <button className="quiet" disabled={busy} onClick={() => setConfirmation('others')}>Esci dagli altri dispositivi</button>}
        {confirmation && <div className="space-y-2 border-t pt-3">
          <p>{confirmation === 'others' ? 'Revocare tutti gli altri accessi?' : 'Revocare l’accesso a questo dispositivo?'}</p>
          <div className="flex flex-wrap gap-3">
            <button className="action" disabled={busy} onClick={() => void revoke()}>Conferma revoca</button>
            <button className="quiet" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</button>
          </div>
        </div>}
        <p aria-live="polite">{message}</p>
      </div>}
    </details>
  );
}
