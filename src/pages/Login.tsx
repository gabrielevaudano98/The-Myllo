import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Mail, AlertCircle, CheckCircle2 } from 'lucide-react';
import './Login.css';
import { Brand } from '../components/Header';
import { useSession } from '../contexts/SessionContext';
import { authClient as neonAuth } from '../services/auth';
import { withReturn } from '../navigation/returnTo';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'magic' | 'reset';
const titles: Record<Mode, string> = {
  login: 'Bentornato.', register: 'Crea il tuo account.', verify: 'Verifica la tua email.',
  forgot: 'Recupera la password.', magic: 'Accedi senza password.', reset: 'Scegli una nuova password.',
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
// The open screen travels with the callback: a provider or an emailed link may land in another tab (#4).
const callback = (mode = 'callback') => withReturn(new URL('/?auth=' + mode, location.origin).href, location.hash);
// Follow only the expected HTTPS authorization origin; reject userinfo,
// lookalike domains and non-default ports. Provider activation is separate.
const providerOrigins: Record<Provider, string> = {
  google: 'https://accounts.google.com',
  apple: 'https://appleid.apple.com',
  microsoft: 'https://login.microsoftonline.com',
};
/** Neon Auth returns its own hosted init URL (which then redirects to the provider) when disableRedirect is set. */
const neonSocialInit = (url: URL) => {
  try {
    const auth = new URL(import.meta.env.VITE_NEON_AUTH_URL as string);
    return url.origin === auth.origin && url.pathname === auth.pathname.replace(/\/$/, '') + '/sign-in/social/init';
  } catch { return false; }
};
function isProviderRedirect(provider: Provider, value?: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password) return false;
    return url.origin === providerOrigins[provider] || (url.protocol === 'https:' && neonSocialInit(url));
  } catch { return false; }
}
type AuthError = { code?: string; status?: number } | null | undefined;

function errorText(error: AuthError) {
  switch (error?.code?.toUpperCase()) {
    case 'INVALID_EMAIL_OR_PASSWORD': case 'INVALID_PASSWORD': case 'USER_NOT_FOUND':
      return 'Email o password non corrette. Puoi recuperare la password o usare un altro metodo.';
    case 'OTP_EXPIRED': return 'Il codice è scaduto. Richiedine uno nuovo.';
    case 'INVALID_OTP': return 'Il codice non è corretto. Controlla e riprova.';
    case 'INVALID_TOKEN': return 'Il link è scaduto o è già stato usato. Richiedine uno nuovo.';
    case 'ACCOUNT_NOT_LINKED': return 'Questo account Myllo esiste già. Accedi con email e password, verifica l’indirizzo email e collega Google da Impostazioni → Sicurezza dell’account.';
    case 'EMAIL_NOT_VERIFIED': return 'Verifica il tuo indirizzo email prima di accedere con Google. Accedi con email e password per ricevere il codice.';
    case 'ACCESS_DENIED': return 'L’accesso è stato annullato. Puoi riprovare o accedere con email.';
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
  const [mode, setMode] = useState<Mode>(() => {
    const state = settings().get('auth');
    if (state === 'reset') return 'reset';
    return magicEnabled && state === 'magic-error' ? 'magic' : 'login';
  });
  const [recoveringMagic, setRecoveringMagic] = useState(() => settings().get('auth') === 'magic-error');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string>('');
  const [error, setError] = useState(() => {
    if (mode === 'reset' && (!resetToken || settings().has('error'))) {
      return 'Il link di recupero non è valido o è scaduto. Richiedine uno nuovo.';
    }
    if (recoveringMagic) return magicEnabled
      ? 'Non è stato possibile usare il link. Puoi richiederne uno nuovo o accedere con la password.'
      : 'Non è stato possibile usare il link. Accedi con la password.';
    const code = settings().get('error');
    if (!code) return '';
    if (['account_not_linked', 'email_not_verified', 'access_denied', 'invalid_token'].includes(code.toLowerCase())) return errorText({ code });
    return 'Accesso interrotto o link non valido. Riprova o scegli un altro metodo.';
  });
  const [notice, setNotice] = useState(() => settings().get('auth') === 'password-updated'
    ? 'Password aggiornata. Accedi con quella nuova.' : '');
  const [retryAt, setRetryAt] = useState({ verify: 0, forgot: 0, magic: 0 });
  const [now, setNow] = useState(Date.now);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (resetToken || recoveringMagic) {
      const current = new URL(location.href);
      current.searchParams.delete('token');
      if (recoveringMagic) {
        current.searchParams.delete('auth');
        current.searchParams.delete('error');
      }
      history.replaceState(null, '', current.pathname + current.search + current.hash);
    }
  }, [resetToken, recoveringMagic]);
  useEffect(() => { if (error) alertRef.current?.focus(); }, [error]);
  const deadline = mode === 'verify' || mode === 'forgot' || mode === 'magic' ? retryAt[mode] : 0;
  useEffect(() => {
    if (Date.now() >= deadline) return;
    const id = window.setInterval(() => { setNow(Date.now()); if (Date.now() >= deadline) clearInterval(id); }, 1000);
    return () => window.clearInterval(id);
  }, [deadline]);
  const remaining = Math.max(0, Math.ceil((deadline - Math.max(now, Date.now())) / 1000));
  const armResend = (channel: keyof typeof retryAt) => {
    const time = Date.now();
    setNow(time);
    setRetryAt(previous => ({ ...previous, [channel]: time + 60_000 }));
  };
  const change = (next: Mode) => {
    if (pending.current) return;
    if (settings().has('auth')) history.replaceState(null, '', location.pathname);
    setRecoveringMagic(false);
    setMode(next); setPassword(''); setShow(false); setOtp(''); setError(''); setNotice('');
  };
  // `execute` resolves true when the page is navigating away: keep the busy state until the browser leaves.
  const run = async (execute: (signal: AbortSignal) => Promise<void | boolean>, action = 'form') => {
    if (pending.current) return;
    if (!navigator.onLine) { setError('Sei offline. Riconnettiti e riprova.'); return; }
    const attempt = new AbortController();
    pending.current = attempt;
    setBusy(true); setBusyAction(action); setError(''); setNotice('');
    const finish = () => {
      if (pending.current !== attempt) return;
      pending.current = null;
      setBusy(false);
      setBusyAction('');
    };
    const timer = setTimeout(() => {
      if (attempt.signal.aborted) return;
      attempt.abort();
      setError('La richiesta ha impiegato troppo tempo. Controlla la connessione e riprova.');
      finish();
    }, 20_000);
    let leaving = false;
    try {
      leaving = (await execute(attempt.signal)) === true;
    } catch {
      if (!attempt.signal.aborted) setError('Connessione al servizio interrotta. Riprova tra poco.');
    } finally {
      clearTimeout(timer);
      if (!attempt.signal.aborted && !leaving) finish();
      // Back/forward cache can restore this page after the redirect: make it usable again.
      if (leaving) addEventListener('pageshow', e => { if (e.persisted) finish(); }, { once: true });
    }
  };
  const acceptSession = async (signal: AbortSignal) => {
    if (!await refreshSession(signal) && !signal.aborted) {
      setError('Sessione non disponibile. Consenti i cookie per Myllo e riprova.');
    }
  };
  const verifyAddress = async (address: string, signal: AbortSignal) => {
    setMode('verify'); setPassword(''); setShow(false);
    // Switching screens must not bypass the resend delay.
    if (Date.now() < retryAt.verify) {
      setNotice('Attendi prima di richiedere un nuovo codice.');
      return;
    }
    armResend('verify');
    const { error: sendError } = await neonAuth.emailOtp.sendVerificationOtp({
      email: address, type: 'email-verification',
    }, { signal });
    if (signal.aborted) return;
    if (sendError) setError(errorText(sendError));
    else setNotice('Controlla la posta in arrivo e la cartella spam.');
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if ((mode === 'magic' || mode === 'forgot') && Date.now() < retryAt[mode]) return;
    void run(async signal => {
      const address = email.trim();
      switch (mode) {
        case 'login': {
          const result = await neonAuth.signIn.email({ email: address, password }, { signal });
          if (signal.aborted) return;
          if (result.error?.code === 'EMAIL_NOT_VERIFIED') await verifyAddress(address, signal);
          else if (result.error) setError(errorText(result.error));
          else await acceptSession(signal);
          break;
        }
        case 'register': {
          const result = await neonAuth.signUp.email({ name: name.trim(), email: address, password }, { signal });
          if (signal.aborted) return;
          if (result.error?.code === 'USER_ALREADY_EXISTS' || result.error?.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
            setNotice('Puoi provare ad accedere o a recuperare la password.');
          } else if (result.error) setError(errorText(result.error));
          else {
            setMode('verify'); setPassword(''); setShow(false); armResend('verify');
            setNotice('Controlla la posta in arrivo e la cartella spam.');
          }
          break;
        }
        case 'verify': {
          const result = await neonAuth.emailOtp.verifyEmail({ email: address, otp: otp.trim() }, { signal });
          if (signal.aborted) return;
          if (result.error) { setError(errorText(result.error)); break; }
          if (!await refreshSession(signal) && !signal.aborted) {
            setMode('login'); setOtp(''); setNotice('Email verificata. Accedi con la tua password.');
          }
          break;
        }
        case 'forgot': {
          armResend('forgot');
          const result = await neonAuth.requestPasswordReset({ email: address, redirectTo: callback('reset') }, { signal });
          if (signal.aborted) return;
          if (result.error && result.error.status !== 404) setError(errorText(result.error));
          else setNotice('Se esiste un account associato, riceverai le istruzioni. Controlla anche lo spam.');
          break;
        }
        case 'magic': {
          armResend('magic');
          const result = await neonAuth.signIn.magicLink({ email: address, callbackURL: callback(), errorCallbackURL: callback('magic-error') }, { signal });
          if (signal.aborted) return;
          if (result.error && result.error.status !== 404) setError(errorText(result.error));
          else setNotice('Se esiste un account associato, riceverai un link per accedere.');
          break;
        }
        case 'reset': {
          if (!resetToken) { setError('Il link è scaduto o non è valido. Richiedine uno nuovo.'); break; }
          const result = await neonAuth.resetPassword({ token: resetToken, newPassword: password }, { signal });
          if (signal.aborted) return;
          if (result.error) setError(errorText(result.error));
          else {
            location.replace(callback('password-updated'));
          }
          break;
        }
      }
    });
  };
  const social = (provider: Provider) => void run(async signal => {
    const result = await neonAuth.signIn.social({ provider, disableRedirect: true, callbackURL: callback(), errorCallbackURL: callback() }, { signal });
    if (signal.aborted) return;
    if (result.error) { setError(errorText(result.error)); return; }
    // Only the active attempt may follow the provider's authorization URL.
    const url = result.data?.url;
    if (!url || !isProviderRedirect(provider, url)) { setError(errorText(null)); return; }
    location.assign(url);
    return true;
  }, provider);
  const passwordMode = mode === 'login' || mode === 'register' || mode === 'reset';
  const emailMode = mode !== 'reset' && mode !== 'verify';
  const primaryMode = mode === 'login' || mode === 'register';
  const modeDescription: Record<Mode, string> = {
    login: 'Accedi per continuare il tuo lavoro.',
    register: 'Organizza i tuoi clienti e prepara i tuoi preventivi.',
    verify: 'Inserisci il codice di 6 cifre inviato al tuo indirizzo email.',
    forgot: 'Ti invieremo le istruzioni per scegliere una nuova password.',
    magic: 'Ricevi un link personale per accedere al tuo account, valido per 10 minuti.',
    reset: 'Scegli una password sicura per proteggere il tuo account.',
  };
  const returning = mode === 'login';
  const emailHint = email.replace(/^(.).+(@.+)$/, '$1•••$2');
  const showSocial = primaryMode && enabledProviders.length > 0;
  const waitingForLink = (mode === 'magic' || mode === 'forgot') && remaining > 0;

  return (
    <main className="auth-shell">
      <aside className="auth-intro">
        <Brand />
        <div className="auth-intro-copy">
          <h1>Dal sopralluogo<br/>al preventivo.</h1>
          <p>Un unico spazio per misurare, organizzare i clienti e creare preventivi professionali.</p>
        </div>
      </aside>

      <div className="auth-main">
        <div className="auth-mobile-brand"><Brand /></div>
        <section className="auth-card" aria-labelledby="access-title">
          {!primaryMode && <button type="button" className="auth-back" disabled={busy} onClick={() => change('login')}>
            <ArrowLeft size={17} aria-hidden="true" /> {mode === 'magic' ? 'Accedi con la password' : 'Torna all’accesso'}
          </button>}
          <header className="auth-heading">
            <h2 id="access-title">{titles[mode]}</h2>
            <p>{modeDescription[mode]}</p>
          </header>

          {showSocial && <>
            <div className="auth-social" aria-label="Accedi con un altro account">
              {enabledProviders.map(provider => <button key={provider} type="button" disabled={busy}
                onClick={() => social(provider)} className="auth-provider">
                {busyAction === provider ? <Loader2 className="auth-spin" size={20} aria-hidden="true"/>
                  : provider === 'google' ? <GoogleMark /> : <span className="auth-provider-initial" aria-hidden="true">{providers[provider][0]}</span>}
                <span>{busyAction === provider ? 'Apro ' + providers[provider] + '…' : 'Continua con ' + providers[provider]}</span>
              </button>)}
            </div>
            <div className="auth-divider"><span>oppure con email</span></div>
          </>}

          {error && <p ref={alertRef} tabIndex={-1} role="alert" className="auth-message auth-error">
            <AlertCircle size={19} aria-hidden="true"/><span>{error}</span>
          </p>}
          {notice && <p role="status" className="auth-message auth-success">
            <CheckCircle2 size={19} aria-hidden="true"/><span>{notice}</span>
          </p>}
          {mode === 'verify' && <div className="auth-verify-address"><Mail size={18} aria-hidden="true"/><span>{emailHint}</span></div>}

          <form onSubmit={submit} className="auth-form" aria-busy={busy}>
            {mode === 'register' && <label className="auth-field">Nome
              <input autoComplete="name" required maxLength={100} value={name}
                placeholder="Il tuo nome" onChange={event => setName(event.target.value)} />
            </label>}
            {emailMode && <label className="auth-field">Email
              <input type="email" inputMode="email" autoComplete="email" required maxLength={254}
                placeholder="nome@esempio.it" value={email} onChange={event => setEmail(event.target.value)} />
            </label>}
            {passwordMode && <div className="auth-field">
              <div className="auth-field-label">
                <label htmlFor="access-password">Password</label>
                {returning && <button type="button" className="auth-text-button" disabled={busy} onClick={() => change('forgot')}>Password dimenticata?</button>}
              </div>
              <div className="auth-password-wrap">
                <input id="access-password" type={show ? 'text' : 'password'}
                  autoComplete={returning ? 'current-password' : 'new-password'} required
                  minLength={returning ? undefined : 12} maxLength={128}
                  aria-describedby={returning ? undefined : 'password-policy'}
                  placeholder={returning ? 'La tua password' : 'Almeno 12 caratteri'}
                  value={password} onChange={event => setPassword(event.target.value)} />
                <button type="button" className="auth-password-toggle" aria-controls="access-password"
                  aria-label={show ? 'Nascondi password' : 'Mostra password'} aria-pressed={show}
                  onClick={() => setShow(!show)}>{show ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button>
              </div>
              {!returning && <p id="password-policy" className="auth-hint">Usa almeno 12 caratteri.</p>}
            </div>}
            {mode === 'verify' && <label className="auth-field">Codice di verifica
              <input className="auth-code" autoComplete="one-time-code" inputMode="numeric"
                pattern="[0-9]{6}" maxLength={6} required placeholder="000000" value={otp}
                onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0,6))} />
            </label>}
            <button type="submit" className="auth-submit"
              disabled={busy || waitingForLink || (mode === 'reset' && !resetToken)}>
              {busyAction === 'form' && <Loader2 size={19} className="auth-spin" aria-hidden="true"/>}
              {busyAction === 'form' ? 'Attendi…' : waitingForLink ? 'Riprova tra ' + remaining + ' s' : recoveringMagic && mode === 'magic' ? 'Richiedi un nuovo link' : labels[mode]}
              {!busy && !waitingForLink && <ArrowRight size={18} aria-hidden="true"/>}
            </button>
          </form>

          {returning && magicEnabled && <button type="button" className="auth-magic" disabled={busy} onClick={() => change('magic')}>
            <Mail size={18} aria-hidden="true"/> Accedi con un link via email
          </button>}
          {mode === 'verify' && <div className="auth-secondary">
            <span>Non hai ricevuto il codice?</span>
            <button type="button" className="auth-text-button" disabled={busy || remaining > 0}
              onClick={() => void run(signal => verifyAddress(email.trim(), signal), 'resend')}>
              {busyAction === 'resend' ? 'Invio…' : remaining ? 'Invia di nuovo tra ' + remaining + ' s' : 'Invia un nuovo codice'}
            </button>
          </div>}
          {mode === 'reset' && <div className="auth-secondary">
            <button type="button" className="auth-text-button" disabled={busy} onClick={() => change('forgot')}>Richiedi un nuovo link</button>
          </div>}
          {primaryMode && <div className="auth-switch">
            <span>{returning ? 'Non hai ancora un account?' : 'Hai già un account?'}</span>
            <button type="button" disabled={busy} className="auth-text-button" onClick={() => change(returning ? 'register' : 'login')}>
              {returning ? 'Registrati' : 'Accedi'}
            </button>
          </div>}
        </section>
      </div>
    </main>
  );
}

function GoogleMark() {
  return <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.2 3.6l6.85-6.85C35.9 2.4 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.08-.38-4.55H24v9.02h12.94a11.1 11.1 0 0 1-4.8 7.29l7.73 6C44.38 38.13 46.98 32 46.98 24.55z"/>
    <path fill="#FBBC05" d="M10.53 28.59a14.36 14.36 0 0 1 0-9.18l-7.98-6.19a24.05 24.05 0 0 0 0 21.56l7.98-6.19z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
  </svg>;
}
