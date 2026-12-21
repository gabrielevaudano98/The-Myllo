import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Mail, AlertCircle, CheckCircle2, WifiOff } from 'lucide-react';
import './Login.css';
import { Brand } from '../components/Header';
import { useSession } from '../contexts/SessionContext';
import { authClient as neonAuth } from '../services/auth';
import { withReturn } from '../navigation/returnTo';
import { notifyPasswordChanged, readResetNotice } from '../services/authNotice';
import { outcomeOf, startAuthPhase, type AuthOutcome, type AuthPhase } from '../services/authTelemetry';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'magic' | 'reset';
const titles: Record<Mode, string> = {
  login: 'Bentornato.', register: 'Crea il tuo account.', verify: 'Controlla la tua posta.',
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

type Field = 'name' | 'email' | 'password' | 'otp';
const fieldIds: Record<Field, string> = { name: 'auth-name', email: 'auth-email', password: 'access-password', otp: 'auth-otp' };
const modeFields: Record<Mode, Field[]> = {
  login: ['email', 'password'], register: ['name', 'email', 'password'], verify: ['otp'],
  forgot: ['email'], magic: ['email'], reset: ['password'],
};
// Identical for a new and an already registered address: sign-up must not reveal which one it was.
const signUpNotice = 'Se l’indirizzo può essere registrato, riceverai un codice. Hai già un account? Accedi o recupera la password.';
const otpErrors = ['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS'];
function fieldProblem(field: Field, value: string, newPassword: boolean) {
  switch (field) {
    case 'name': return value.trim() ? '' : 'Inserisci il tuo nome.';
    case 'email':
      if (!value.trim()) return 'Inserisci il tuo indirizzo email.';
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? '' : 'Scrivi un indirizzo email completo, per esempio nome@esempio.it.';
    case 'password':
      if (!value) return 'Inserisci la password.';
      if (newPassword && value.length < 12) return 'La password deve avere almeno 12 caratteri.';
      return value.length > 128 ? 'La password può avere al massimo 128 caratteri.' : '';
    case 'otp': return /^\d{6}$/.test(value) ? '' : 'Inserisci il codice di 6 cifre.';
  }
}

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
    case 'TOO_MANY_ATTEMPTS': return 'Troppi tentativi: questo codice non è più valido. Richiedine uno nuovo.';
    case 'INVALID_ORIGIN': return 'Apri Myllo dal sito ufficiale myllo.tyave.com.';
    case 'PASSWORD_TOO_SHORT': return 'Scegli una password di almeno 12 caratteri.';
  }
  if (error?.status === 429) return 'Hai fatto troppi tentativi. Attendi prima di riprovare.';
  return 'Non è stato possibile completare la richiesta. Riprova tra poco.';
}

export function Login() {
  const { refreshSession } = useSession();
  const [resetToken] = useState(() => settings().get('token') || '');
  const [resetNotice] = useState(() => readResetNotice(location.search));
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
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [focusRequest, setFocusRequest] = useState<{ field: Field } | null>(null);
  const [verifyFrom, setVerifyFrom] = useState<'login' | 'register'>('register');
  const [tokenDead, setTokenDead] = useState(() => mode === 'reset' && (!resetToken || settings().has('error')));
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!focusRequest) return;
    const input = document.getElementById(fieldIds[focusRequest.field]);
    // Re-focus so the field and its error are announced even if it already had focus.
    if (document.activeElement === input) input?.blur();
    input?.focus();
  }, [focusRequest]);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (resetToken || recoveringMagic || settings().has('notice')) {
      const current = new URL(location.href);
      current.searchParams.delete('token');
      current.searchParams.delete('notice');
      if (recoveringMagic) {
        current.searchParams.delete('auth');
        current.searchParams.delete('error');
      }
      history.replaceState(null, '', current.pathname + current.search + current.hash);
    }
  }, [resetToken, recoveringMagic]);
  useEffect(() => { if (error) alertRef.current?.focus(); }, [error]);
  // The service refused for too many requests: every submit waits, longer each time it happens again (#17).
  const [limited, setLimited] = useState({ until: 0, times: 0 });
  const outcome = useRef<AuthOutcome>('ok');
  const report = (failure: AuthError) => {
    if (outcome.current === 'ok') outcome.current = outcomeOf(failure);
    if (failure?.status !== 429) return;
    setNow(Date.now());
    setLimited(({ times }) => ({ times: times + 1, until: Date.now() + Math.min(60, 10 * 2 ** times) * 1000 }));
  };
  const resendDeadline = mode === 'verify' || mode === 'forgot' || mode === 'magic' ? retryAt[mode] : 0;
  const deadline = Math.max(resendDeadline, limited.until);
  useEffect(() => {
    if (Date.now() >= deadline) return;
    const id = window.setInterval(() => { setNow(Date.now()); if (Date.now() >= deadline) clearInterval(id); }, 1000);
    return () => window.clearInterval(id);
  }, [deadline]);
  const secondsTo = (time: number) => Math.max(0, Math.ceil((time - Math.max(now, Date.now())) / 1000));
  const remaining = secondsTo(deadline);
  const blocked = secondsTo(limited.until);
  const armResend = (channel: keyof typeof retryAt) => {
    const time = Date.now();
    setNow(time);
    setRetryAt(previous => ({ ...previous, [channel]: time + 60_000 }));
  };
  const change = (next: Mode) => {
    if (pending.current) return;
    if (settings().has('auth')) history.replaceState(null, '', location.pathname + location.hash);
    setRecoveringMagic(false);
    setMode(next); setPassword(''); setShow(false); setOtp(''); setError(''); setNotice('');
    setFieldErrors({});
  };
  const validate = (fields: Field[]) => {
    const values: Record<Field, string> = { name, email, password, otp };
    const problems: Partial<Record<Field, string>> = {};
    for (const field of fields) {
      const problem = fieldProblem(field, values[field], mode !== 'login');
      if (problem) problems[field] = problem;
    }
    setFieldErrors(problems);
    const first = fields.find(field => problems[field]);
    if (!first) return true;
    setError(''); setFocusRequest({ field: first });
    return false;
  };
  const edit = (field: Field, set: (value: string) => void, value: string) => {
    set(value);
    if (fieldErrors[field]) setFieldErrors(previous => ({ ...previous, [field]: undefined }));
  };
  const invalid = (field: Field, describedBy?: string) => ({
    id: fieldIds[field],
    'aria-invalid': fieldErrors[field] ? true : undefined,
    'aria-describedby': [describedBy, fieldErrors[field] && fieldIds[field] + '-error'].filter(Boolean).join(' ') || undefined,
  });
  const fieldError = (field: Field) => fieldErrors[field] && <p id={fieldIds[field] + '-error'} className="auth-field-error">
    <AlertCircle size={16} aria-hidden="true"/><span>{fieldErrors[field]}</span>
  </p>;
  // `execute` resolves true when the page is navigating away: keep the busy state until the browser leaves.
  const run = async (execute: (signal: AbortSignal) => Promise<void | boolean>, action = 'form') => {
    if (pending.current) return;
    if (!navigator.onLine) { setError('Sei offline. Riconnettiti e riprova.'); return; }
    if (Date.now() < limited.until) return;
    const attempt = new AbortController();
    pending.current = attempt;
    const phase: AuthPhase = action === 'form' ? mode : action === 'resend' ? 'resend' : 'social';
    const measured = startAuthPhase(phase);
    outcome.current = 'ok';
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
      measured('timeout');
      setError('La richiesta ha impiegato troppo tempo. Controlla la connessione e riprova.');
      finish();
    }, 20_000);
    let leaving = false;
    try {
      leaving = (await execute(attempt.signal)) === true;
      measured(attempt.signal.aborted ? 'cancelled' : outcome.current);
    } catch {
      measured(attempt.signal.aborted ? 'cancelled' : navigator.onLine ? 'network' : 'offline');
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
    setMode('verify'); setPassword(''); setShow(false); setFieldErrors({});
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
    report(sendError);
    if (sendError) setError(errorText(sendError));
    else setNotice('Controlla la posta in arrivo e la cartella spam.');
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if ((mode === 'magic' || mode === 'forgot') && Date.now() < retryAt[mode]) return;
    if (!validate(modeFields[mode])) return;
    void run(async signal => {
      const address = email.trim();
      switch (mode) {
        case 'login': {
          const result = await neonAuth.signIn.email({ email: address, password }, { signal });
          if (signal.aborted) return;
          report(result.error);
          if (result.error?.code === 'EMAIL_NOT_VERIFIED') { setVerifyFrom('login'); await verifyAddress(address, signal); }
          else if (result.error) setError(errorText(result.error));
          else await acceptSession(signal);
          break;
        }
        case 'register': {
          const result = await neonAuth.signUp.email({ name: name.trim(), email: address, password }, { signal });
          if (signal.aborted) return;
          report(result.error);
          const exists = result.error?.code?.toUpperCase().startsWith('USER_ALREADY_EXISTS');
          if (result.error && !exists) setError(errorText(result.error));
          else {
            setMode('verify'); setVerifyFrom('register'); setPassword(''); setShow(false); armResend('verify');
            setNotice(signUpNotice);
          }
          break;
        }
        case 'verify': {
          const result = await neonAuth.emailOtp.verifyEmail({ email: address, otp: otp.trim() }, { signal });
          if (signal.aborted) return;
          report(result.error);
          if (result.error) {
            const code = result.error.code?.toUpperCase() || '';
            if (otpErrors.includes(code)) {
              setOtp(''); setFieldErrors({ otp: errorText(result.error) }); setFocusRequest({ field: 'otp' });
            } else setError(errorText(result.error));
            break;
          }
          if (!await refreshSession(signal) && !signal.aborted) {
            setMode('login'); setOtp(''); setNotice('Email verificata. Accedi con la tua password.');
          }
          break;
        }
        case 'forgot': {
          armResend('forgot');
          const result = await neonAuth.requestPasswordReset({ email: address, redirectTo: callback('reset') }, { signal });
          if (signal.aborted) return;
          report(result.error);
          if (result.error && result.error.status !== 404 && result.error.code?.toUpperCase() !== 'USER_NOT_FOUND') setError(errorText(result.error));
          else setNotice('Se esiste un account associato, riceverai le istruzioni. Controlla anche lo spam.');
          break;
        }
        case 'magic': {
          armResend('magic');
          const result = await neonAuth.signIn.magicLink({ email: address, callbackURL: callback(), errorCallbackURL: callback('magic-error') }, { signal });
          if (signal.aborted) return;
          report(result.error);
          if (result.error && result.error.status !== 404) setError(errorText(result.error));
          else setNotice('Se esiste un account associato, riceverai un link per accedere.');
          break;
        }
        case 'reset': {
          if (!resetToken) { setTokenDead(true); setError('Il link è scaduto o non è valido. Richiedine uno nuovo.'); break; }
          const result = await neonAuth.resetPassword({ token: resetToken, newPassword: password }, { signal });
          // Even after a timeout: the password did change, so its owner is told.
          if (!result.error) await notifyPasswordChanged(resetNotice);
          if (signal.aborted) return;
          report(result.error);
          if (result.error) {
            if (result.error.code?.toUpperCase() === 'INVALID_TOKEN') setTokenDead(true);
            setError(errorText(result.error));
          }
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
    report(result.error);
    if (result.error) { setError(errorText(result.error)); return; }
    // Only the active attempt may follow the provider's authorization URL.
    const url = result.data?.url;
    if (!url || !isProviderRedirect(provider, url)) { setError(errorText(null)); return; }
    location.assign(url);
    return true;
  }, provider);
  const correctEmail = () => {
    if (pending.current) return;
    change(verifyFrom);
    setFocusRequest({ field: 'email' });
  };
  // For someone who already received a code (e.g. closed the page): nothing is sent.
  const haveCode = () => {
    if (pending.current || !validate(['email'])) return;
    change('verify');
    setVerifyFrom('register');
    setFocusRequest({ field: 'otp' });
  };
  const passwordMode = mode === 'login' || mode === 'register' || mode === 'reset';
  const emailMode = mode !== 'reset' && mode !== 'verify';
  const primaryMode = mode === 'login' || mode === 'register';
  const modeDescription: Record<Mode, string> = {
    login: 'Accedi per continuare il tuo lavoro.',
    register: 'Organizza i tuoi clienti e prepara i tuoi preventivi.',
    verify: 'Inserisci il codice di 6 cifre ricevuto via email. Il codice scade dopo pochi minuti.',
    forgot: 'Ti invieremo le istruzioni per scegliere una nuova password.',
    magic: 'Ricevi un link personale per accedere al tuo account, valido per 10 minuti.',
    reset: 'Scegli una password sicura per proteggere il tuo account.',
  };
  const returning = mode === 'login';
  const emailHint = email.trim().replace(/^(.)[^@]*(@.+)$/, '$1•••$2');
  const deadReset = mode === 'reset' && tokenDead;
  const showSocial = primaryMode && enabledProviders.length > 0;
  const wait = mode === 'magic' || mode === 'forgot' ? remaining : blocked;
  const waitingForLink = wait > 0;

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
              {enabledProviders.map(provider => <button key={provider} type="button" disabled={busy || blocked > 0}
                onClick={() => social(provider)} className="auth-provider">
                {busyAction === provider ? <Loader2 className="auth-spin" size={20} aria-hidden="true"/>
                  : provider === 'google' ? <GoogleMark /> : <span className="auth-provider-initial" aria-hidden="true">{providers[provider][0]}</span>}
                <span>{busyAction === provider ? 'Apro ' + providers[provider] + '…' : 'Continua con ' + providers[provider]}</span>
              </button>)}
            </div>
            <div className="auth-divider"><span>oppure con email</span></div>
          </>}

          {offline && <p role="status" className="auth-message auth-offline">
            <WifiOff size={19} aria-hidden="true"/><span>Sei offline. Per continuare serve la connessione.</span>
          </p>}
          {error && <p ref={alertRef} tabIndex={-1} role="alert" className="auth-message auth-error">
            <AlertCircle size={19} aria-hidden="true"/><span>{error}</span>
          </p>}
          {notice && <p role="status" className="auth-message auth-success">
            <CheckCircle2 size={19} aria-hidden="true"/><span>{notice}</span>
          </p>}
          {mode === 'verify' && <div className="auth-verify-address"><Mail size={18} aria-hidden="true"/><span>{emailHint}</span>
            <button type="button" className="auth-text-button" disabled={busy} onClick={correctEmail}>Correggi email</button>
          </div>}

          {deadReset ? <button type="button" className="auth-submit" onClick={() => change('forgot')}>
            Richiedi un nuovo link <ArrowRight size={18} aria-hidden="true"/>
          </button> : <form noValidate onSubmit={submit} className="auth-form" aria-busy={busy}>
            {mode === 'register' && <div className="auth-field">
              <label htmlFor={fieldIds.name}>Nome</label>
              <input {...invalid('name')} autoComplete="name" required maxLength={100} value={name}
                placeholder="Il tuo nome" onChange={event => edit('name', setName, event.target.value)} />
              {fieldError('name')}
            </div>}
            {emailMode && <div className="auth-field">
              <label htmlFor={fieldIds.email}>Email</label>
              <input {...invalid('email')} type="email" inputMode="email" autoComplete="email" required maxLength={254}
                placeholder="nome@esempio.it" value={email} onChange={event => edit('email', setEmail, event.target.value)} />
              {fieldError('email')}
            </div>}
            {passwordMode && <div className="auth-field">
              <div className="auth-field-label">
                <label htmlFor="access-password">Password</label>
                {returning && <button type="button" className="auth-text-button" disabled={busy} onClick={() => change('forgot')}>Password dimenticata?</button>}
              </div>
              <div className="auth-password-wrap">
                <input {...invalid('password', returning ? undefined : 'password-policy')} type={show ? 'text' : 'password'}
                  autoComplete={returning ? 'current-password' : 'new-password'} required
                  minLength={returning ? undefined : 12} maxLength={128}
                  placeholder={returning ? 'La tua password' : 'Almeno 12 caratteri'}
                  value={password} onChange={event => edit('password', setPassword, event.target.value)} />
                <button type="button" className="auth-password-toggle" aria-controls="access-password"
                  aria-label={show ? 'Nascondi password' : 'Mostra password'} aria-pressed={show}
                  onClick={() => setShow(!show)}>{show ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}</button>
              </div>
              {fieldError('password')}
              {!returning && <p id="password-policy" className="auth-hint">Usa almeno 12 caratteri.</p>}
            </div>}
            {mode === 'verify' && <div className="auth-field">
              <label htmlFor={fieldIds.otp}>Codice di verifica</label>
              {/* No maxLength: it would cut a pasted "123 456" before the spaces are removed. */}
              <input {...invalid('otp')} className="auth-code" autoComplete="one-time-code" inputMode="numeric"
                required placeholder="000000" value={otp}
                onChange={event => edit('otp', setOtp, event.target.value.replace(/\D/g, '').slice(0,6))} />
              {fieldError('otp')}
            </div>}
            {mode === 'forgot' && enabledProviders.includes('google') && <p className="auth-hint">
              Di solito entri con Google? Puoi continuare con Google dalla schermata di accesso, oppure impostare da qui anche una password.
            </p>}
            <button type="submit" className="auth-submit" disabled={busy || waitingForLink}>
              {busyAction === 'form' && <Loader2 size={19} className="auth-spin" aria-hidden="true"/>}
              {busyAction === 'form' ? 'Attendi…' : waitingForLink ? 'Riprova tra ' + wait + ' s' : recoveringMagic && mode === 'magic' ? 'Richiedi un nuovo link' : labels[mode]}
              {!busy && !waitingForLink && <ArrowRight size={18} aria-hidden="true"/>}
            </button>
          </form>}

          {returning && magicEnabled && <button type="button" className="auth-magic" disabled={busy} onClick={() => change('magic')}>
            <Mail size={18} aria-hidden="true"/> Accedi con un link via email
          </button>}
          {mode === 'verify' && <div className="auth-secondary">
            <span>Non è arrivato il codice?</span>
            <button type="button" className="auth-text-button" disabled={busy || remaining > 0}
              onClick={() => void run(signal => verifyAddress(email.trim(), signal), 'resend')}>
              {busyAction === 'resend' ? 'Invio…' : remaining ? 'Invia di nuovo tra ' + remaining + ' s' : 'Invia un nuovo codice'}
            </button>
          </div>}
          {mode === 'verify' && <div className="auth-switch">
            <span>Hai già un account?</span>
            <button type="button" disabled={busy} className="auth-text-button" onClick={() => change('login')}>Accedi</button>
            <button type="button" disabled={busy} className="auth-text-button" onClick={() => change('forgot')}>Recupera password</button>
          </div>}
          {mode === 'register' && <div className="auth-secondary">
            <button type="button" disabled={busy} className="auth-text-button" onClick={haveCode}>Ho già un codice</button>
          </div>}
          {mode === 'reset' && !tokenDead && <div className="auth-secondary">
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
