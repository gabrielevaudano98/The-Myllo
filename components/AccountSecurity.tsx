import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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
  getSession(): Promise<Result<{ session: { id: string } }>>;
  listSessions(): Promise<Result<Session[]>>;
  revokeSession(input: { token: string }): Promise<Result<unknown>>;
  revokeOtherSessions(): Promise<Result<unknown>>;
  listAccounts(): Promise<Result<Account[]>>;
};

// These are Better Auth's managed session endpoints.
const auth = neonAuth as unknown as SessionApi;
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
  const [open, setOpen] = useState(false);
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
    setSessions(activeId && list.status === 'fulfilled' && !list.value.error ? list.value.data : null);
    setAccounts(providers.status === 'fulfilled' && !providers.value.error ? providers.value.data : null);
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
    <details className="rounded-2xl border border-slate-200 dark:border-slate-700 p-5"
      onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        <ShieldCheck className="mr-2 inline" size={18} /> Sicurezza dell’account
      </summary>
      {open && <div className="mt-4 space-y-4">
        <h3 className="font-semibold">Metodi di accesso collegati</h3>
        {accounts
          ? <ul>{accounts.map(account => <li key={account.id}>{names[account.providerId] ?? 'Altro metodo'}</li>)}</ul>
          : <p>{busy ? 'Caricamento…' : 'Metodi di accesso non disponibili.'}</p>}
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
