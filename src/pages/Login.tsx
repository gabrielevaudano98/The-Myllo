import React, { useEffect, useRef, useState } from 'react';
import { Brand } from '../components/Header';
import { useSession } from '../contexts/SessionContext';
import { neonAuth } from '../integrations/neon/client';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'magic' | 'reset';
const titles: Record<Mode, string> = {
  login: 'Area di lavoro', register: 'Crea un account', verify: 'Verifica la tua email',
  forgot: 'Recupera la password', magic: 'Accedi con un link', reset: 'Scegli una nuova password',
};
const labels: Record<Mode, string> = {
  login: 'Accedi', register: 'Registrati', verify: 'Verifica codice',
  forgot: 'Invia le istruzioni', magic: 'Invia il link', reset: 'Salva la password',
};
const providers = { google: 'Google', apple: 'Apple', microsoft: 'Microsoft' } as const;
type Provider = keyof typeof providers;
const enabledProviders = (Object.keys(providers) as Provider[]).filter(provider =>
  (import.meta.env.VITE_AUTH_SOCIAL_PROVIDERS || '').split(',').some((value: string) => value.trim() === provider)
);
const magicEnabled = import.meta.env.VITE_AUTH_MAGIC_LINK === 'true';
const settings = () => new URLSearchParams(location.search);
const callback = (mode = 'callback') => new URL('/?auth=' + mode, location.origin).href;
type AuthError = { code?: string; status?: number } | null | undefined;

function errorText(error: AuthError) {
  switch (error?.code) {
    case 'INVALID_EMAIL_OR_PASSWORD': case 'INVALID_PASSWORD': case 'USER_NOT_FOUND':
      return 'Email o password non corrette. Puoi recuperare la password o usare un altro metodo.';
    case 'OTP_EXPIRED': return 'Il codice è scaduto. Richiedine uno nuovo.';
    case 'INVALID_OTP': return 'Il codice non è corretto. Controlla e riprova.';
    case 'INVALID_TOKEN': return 'Il link è scaduto o è già stato usato. Richiedine uno nuovo.';
    case 'ACCOUNT_NOT_LINKED': return 'Accedi con il metodo che hai usato per creare l’account.';
    case 'TOO_MANY_ATTEMPTS': return 'Troppi tentativi. Attendi prima di richiedere un altro codice.';
    case 'INVALID_ORIGIN': return 'Apri Myllo dal sito ufficiale myllo.tyave.com.';
    case 'PASSWORD_TOO_SHORT': return 'Scegli una password di almeno 12 caratteri.';
  }
  if (error?.status === 429) return 'Hai fatto troppi tentativi. Attendi prima di riprovare.';
  return 'Non è stato possibile completare la richiesta. Riprova tra poco.';
}

export function Login() {
  const { refreshSession } = useSession();
  const [resetToken] = useState(() => settings().get('token') || '');
  const [mode, setMode] = useState<Mode>(() => settings().get('auth') === 'reset' ? 'reset' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    if (mode === 'reset' && (!resetToken || settings().has('error'))) {
      return 'Il link di recupero non è valido o è scaduto. Richiedine uno nuovo.';
    }
    return settings().has('error') ? 'Accesso interrotto o link non valido. Riprova o scegli un altro metodo.' : '';
  });
  const [notice, setNotice] = useState(() => settings().get('auth') === 'password-updated'
    ? 'Password aggiornata. Accedi con quella nuova.' : '');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const pending = useRef(false);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (resetToken) {
      const current = new URL(location.href);
      current.searchParams.delete('token');
      history.replaceState(null, '', current.pathname + current.search);
    }
  }, [resetToken]);
  useEffect(() => { if (error) alertRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (!retryAt || now >= retryAt) return;
    const id = window.setInterval(() => { setNow(Date.now()); if (Date.now() >= retryAt) clearInterval(id); }, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const armResend = () => { const time = Date.now(); setNow(time); setRetryAt(time + 60_000); };
  const change = (next: Mode) => {
    if (pending.current) return;
    if (settings().has('auth')) history.replaceState(null, '', location.pathname);
    setRetryAt(0);
    setMode(next); setPassword(''); setShow(false); setOtp(''); setError(''); setNotice('');
  };
  const run = async (execute: () => Promise<void>) => {
    if (pending.current) return;
    if (!navigator.onLine) { setError('Sei offline. Riconnettiti e riprova.'); return; }
    pending.current = true;
    setBusy(true); setError(''); setNotice('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([execute(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), 20000);
      })]);
    }
    catch { setError('Connessione al servizio interrotta. Riprova tra poco.'); }
    finally { clearTimeout(timer); pending.current = false; setBusy(false); }
  };
  const acceptSession = async () => {
    if (!await refreshSession()) {
      setError('Sessione non disponibile. Consenti i cookie per Myllo e riprova, oppure richiedi un link via email.');
    }
  };
  const verifyAddress = async (address: string) => {
    setMode('verify'); setPassword(''); setShow(false); armResend();
    const { error: sendError } = await neonAuth.emailOtp.sendVerificationOtp({
      email: address, type: 'email-verification',
    });
    if (sendError) setError(errorText(sendError));
    else setNotice('Controlla la posta in arrivo e la cartella spam.');
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const address = email.trim();
      switch (mode) {
        case 'login': {
          const result = await neonAuth.signIn.email({ email: address, password });
          if (result.error?.code === 'EMAIL_NOT_VERIFIED') await verifyAddress(address);
          else if (result.error) setError(errorText(result.error));
          else await acceptSession();
          break;
        }
        case 'register': {
          const result = await neonAuth.signUp.email({ name: name.trim(), email: address, password });
          if (result.error?.code === 'USER_ALREADY_EXISTS' || result.error?.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
            setNotice('Puoi provare ad accedere o a recuperare la password.');
          } else if (result.error) setError(errorText(result.error));
          else {
            setMode('verify'); setPassword(''); setShow(false); armResend();
            setNotice('Controlla la posta in arrivo e la cartella spam.');
          }
          break;
        }
        case 'verify': {
          const result = await neonAuth.emailOtp.verifyEmail({ email: address, otp: otp.trim() });
          if (result.error) { setError(errorText(result.error)); break; }
          if (!await refreshSession()) {
            setMode('login'); setOtp(''); setNotice('Email verificata. Accedi con la tua password.');
          }
          break;
        }
        case 'forgot': {
          const result = await neonAuth.requestPasswordReset({ email: address, redirectTo: callback('reset') });
          if (result.error && result.error.status !== 404) setError(errorText(result.error));
          else { armResend(); setNotice('Se esiste un account associato, riceverai le istruzioni. Controlla anche lo spam.'); }
          break;
        }
        case 'magic': {
          const result = await neonAuth.signIn.magicLink({ email: address, callbackURL: callback(), errorCallbackURL: callback() });
          if (result.error && result.error.status !== 404) setError(errorText(result.error));
          else { armResend(); setNotice('Se esiste un account associato, riceverai un link per accedere.'); }
          break;
        }
        case 'reset': {
          if (!resetToken) { setError('Il link è scaduto o non è valido. Richiedine uno nuovo.'); break; }
          const result = await neonAuth.resetPassword({ token: resetToken, newPassword: password });
          if (result.error) setError(errorText(result.error));
          else {
            location.replace(callback('password-updated'));
          }
          break;
        }
      }
    });
  };
  const social = (provider: Provider) => void run(async () => {
    const result = await neonAuth.signIn.social({ provider, callbackURL: callback(), errorCallbackURL: callback() });
    if (result.error) setError(errorText(result.error));
  });
  const passwordMode = mode === 'login' || mode === 'register' || mode === 'reset';
  const emailMode = mode !== 'reset' && mode !== 'verify';
  const primaryMode = mode === 'login' || mode === 'register';
  const contactHint = mode === 'forgot' ? 'Ti invieremo le istruzioni per scegliere una nuova password.'
    : mode === 'magic' ? 'Se hai già un account, riceverai un link monouso valido per 10 minuti.'
    : mode === 'verify' ? 'Inserisci il codice che hai ricevuto. Controlla anche la cartella spam.' : '';
  const inputStyle = 'block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
  const actionStyle = 'block w-full rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-60';
  const linkStyle = 'text-sm underline underline-offset-2 disabled:opacity-60';

  return (
    <div className="welcome">
      <aside><Brand/><h1>Dal sopralluogo<br/>al preventivo.</h1>
        <p>Misura pareti e soffitti, scegli le finiture e prepara il preventivo in PDF per il cliente.</p>
        <div className="paper" aria-hidden="true"><div/><div/><div/></div>
      </aside>
      <section className="access space-y-4 pb-8" aria-labelledby="access-title">
        <h2 id="access-title">{titles[mode]}</h2>
        {contactHint && <p className="text-sm">{contactHint}</p>}
        <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
          {mode === 'register' && <label className="block text-sm">Nome
            <input className={inputStyle} autoComplete="name" required maxLength={100} value={name}
              onChange={event => setName(event.target.value)} />
          </label>}
          {emailMode && <label className="block text-sm">Email
            <input className={inputStyle} type="email" autoComplete="email" required maxLength={254}
              value={email} onChange={event => setEmail(event.target.value)} />
          </label>}
          {passwordMode && <div>
            <label htmlFor="access-password" className="block text-sm">Password</label>
            <div className="flex items-center gap-2">
              <input id="access-password" className={inputStyle} type={show ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required
                minLength={mode === 'login' ? undefined : 12} maxLength={128}
                aria-describedby={mode === 'login' ? undefined : 'password-policy'}
                value={password} onChange={event => setPassword(event.target.value)} />
              <button type="button" className={linkStyle} aria-controls="access-password"
                onClick={() => setShow(!show)}>{show ? 'Nascondi' : 'Mostra'}</button>
            </div>
            {mode !== 'login' && <p id="password-policy" className="mt-1 text-sm">Usa almeno 12 caratteri.</p>}
          </div>}
          {mode === 'verify' && <label className="block text-sm">Codice di verifica
            <input className={inputStyle} autoComplete="one-time-code" inputMode="numeric"
              pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={event => setOtp(event.target.value)} />
          </label>}
          <button type="submit" className={actionStyle}
            disabled={busy || ((mode === 'magic' || mode === 'forgot') && remaining > 0) || (mode === 'reset' && !resetToken)}>
            {busy ? 'Attendi…' : (mode === 'magic' || mode === 'forgot') && remaining > 0 ? 'Riprova tra ' + remaining + ' s' : labels[mode]}
          </button>
        </form>
        {error && <p ref={alertRef} tabIndex={-1} role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-900">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900">{notice}</p>}
        <div className="grid gap-1">
          {mode === 'login' && <button className={linkStyle} disabled={busy} onClick={() => change('forgot')}>Password dimenticata?</button>}
          {mode === 'login' && magicEnabled && <button className={linkStyle} disabled={busy} onClick={() => change('magic')}>Accedi con un link via email</button>}
          {mode === 'verify' && <p className="text-center text-sm break-all">Codice inviato a {email.replace(/^(.).+(@.+)$/, "$1•••$2")}</p>}
          {mode === 'verify' && <button className={linkStyle} disabled={busy || remaining > 0}
            onClick={() => void run(() => verifyAddress(email.trim()))}>
            {remaining ? 'Invia di nuovo tra ' + remaining + ' s' : 'Invia un nuovo codice'}
          </button>}
          {mode === 'reset' && <button className={linkStyle} disabled={busy} onClick={() => change('forgot')}>Richiedi un nuovo link</button>}
          <button className={linkStyle} disabled={busy} onClick={() => change(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'Non hai un account? Registrati' : mode === 'verify' ? 'Cambia indirizzo o torna al login' : 'Torna al login'}
          </button>
        </div>
        {primaryMode && enabledProviders.length > 0 && <div className="grid gap-2 border-t border-slate-300 pt-3" aria-label="Accedi con un altro account">
          {enabledProviders.map(provider => <button key={provider} disabled={busy} onClick={() => social(provider)}
            className="rounded-lg border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-60">
            Continua con {providers[provider]}{provider === 'google' ? ' · Beta' : ''}
          </button>)}
          {enabledProviders.includes('google') && <p className="text-xs text-slate-500 text-center">L’accesso Google è in fase di prova. Usa un account abilitato oppure accedi con email.</p>}
        </div>}
      </section>
    </div>
  );
}
