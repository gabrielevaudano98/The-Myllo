// Central error classification and user-facing Italian messages (#47).
// Every screen maps a failure to the same kind and the same wording: what happened + what to do,
// never a status code or a stack trace (docs/DESIGN-SYSTEM.md, «Errori»). Pure: no I/O, no payloads read.
import { classifyRemoteError } from '../domain/syncRetry.ts';
import { isQuotaError, QUOTA_MESSAGE } from '../domain/storageUsage.ts';
import { isChunkLoadError } from './chunkRecovery.ts';

export type ErrorKind =
  | 'offline' | 'timeout' | 'auth' | 'validation' | 'forbidden' | 'not-found' | 'conflict'
  | 'rate-limit' | 'server' | 'storage-full' | 'new-version' | 'unknown';

export interface UserError {
  kind: ErrorKind;
  /** One or two sentences: what happened and how to fix it. */
  message: string;
  /** Whether trying the same action again can help (drives the «Riprova» button). */
  retryable: boolean;
  /** HTTP status or database code when known; for diagnostics only, never shown. */
  code?: string;
}

const MESSAGES: Record<ErrorKind, { message: string; retryable: boolean }> = {
  offline: { message: 'Sei offline. Le modifiche restano su questo dispositivo e partiranno quando torna la rete.', retryable: true },
  timeout: { message: 'La connessione è lenta e la richiesta è scaduta. Riprova tra poco.', retryable: true },
  auth: { message: 'La sessione è scaduta. Accedi di nuovo: le bozze sul dispositivo non vanno perse.', retryable: false },
  validation: { message: 'Alcuni dati non sono validi. Controlla i campi evidenziati e riprova.', retryable: false },
  forbidden: { message: 'Non hai il permesso per questa operazione. Se pensi sia un errore, esci e rientra.', retryable: false },
  'not-found': { message: 'Non trovo più questo elemento. Potrebbe essere stato eliminato: torna all’elenco.', retryable: false },
  conflict: { message: 'Questo elemento è stato modificato altrove. Ricarica per vedere la versione aggiornata.', retryable: false },
  'rate-limit': { message: 'Troppe richieste in poco tempo. Aspetta qualche secondo e riprova.', retryable: true },
  server: { message: 'Il servizio non risponde in questo momento. Le modifiche restano sul dispositivo: riprova tra poco.', retryable: true },
  'storage-full': { message: QUOTA_MESSAGE, retryable: true },
  'new-version': { message: 'Myllo è stato aggiornato mentre questa scheda era aperta. Aggiorna per continuare.', retryable: true },
  unknown: { message: 'Qualcosa non ha funzionato. Riprova: se continua, torna alla Home.', retryable: true },
};

const OFFLINE_RE = /failed to fetch|networkerror|network request failed|load failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|offline/i;
const TIMEOUT_RE = /timed? ?out|timeout|ETIMEDOUT/i;

const pickStatus = (error: unknown): number | undefined => {
  const e = error as any;
  const raw = e?.status ?? e?.statusCode ?? e?.response?.status ?? e?.error?.status ?? e?.cause?.status;
  if (typeof raw === 'number') return raw;
  return typeof raw === 'string' && /^\d{3}$/.test(raw) ? Number(raw) : undefined;
};

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Maps any thrown value (fetch, PostgREST, IndexedDB, render crash) to one kind and one message. */
export function classifyError(error: unknown, online: boolean = isOnline()): UserError {
  const make = (kind: ErrorKind, code?: string): UserError => ({ kind, ...MESSAGES[kind], ...(code ? { code } : {}) });
  if (isQuotaError(error) || (error as any)?.code === 'OFFLINE_QUOTA_EXCEEDED') return make('storage-full');
  if (isChunkLoadError(error)) return make('new-version');

  const status = pickStatus(error);
  const name = typeof (error as any)?.name === 'string' ? (error as any).name : '';
  const text = error instanceof Error ? error.message : typeof (error as any)?.message === 'string' ? (error as any).message : typeof error === 'string' ? error : '';

  // Without a network every transport failure is «offline», whatever the browser says.
  const transport = status == null && (name === 'NetworkError' || OFFLINE_RE.test(text));
  if (!online && (transport || status == null)) return make('offline');
  if (name === 'AbortError' || name === 'TimeoutError' || status === 408 || status === 504 || (status == null && TIMEOUT_RE.test(text))) {
    return make('timeout', status != null ? String(status) : undefined);
  }
  if (transport) return make('offline');

  const failure = classifyRemoteError(error);
  const code = failure.code;
  if (failure.kind === 'auth') return make('auth', code);
  if (status === 429) return make('rate-limit', code);
  if (failure.kind === 'permanent') {
    switch (failure.reason) {
      case 'forbidden': return make('forbidden', code);
      case 'not-found': return make('not-found', code);
      case 'conflict': return make('conflict', code);
      default: return make('validation', code);
    }
  }
  if (status != null && status >= 500) return make('server', code);
  if (failure.kind === 'transient' && code) return make('server', code);
  return make('unknown', code);
}

/** The message to show a person; the one entry point for toasts and InlineStatus. */
export const errorMessage = (error: unknown, online?: boolean): string => classifyError(error, online).message;

// --- Local save states: the editor and settings share one vocabulary (#47) ------------------------

export type SaveState =
  | { state: 'idle' }
  | { state: 'dirty' }
  | { state: 'saving' }
  /** An acknowledged local commit only. The workspace sync indicator owns remote status. */
  | { state: 'saved'; at: Date; offline?: boolean }
  | { state: 'failed' };

const pad = (n: number) => String(n).padStart(2, '0');
export const formatClock = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;

export interface SaveStatusView {
  tone: 'info' | 'warning' | 'success' | 'offline' | 'danger';
  text: string;
  /** Short wording for the editor's phone bar; never implies remote confirmation. */
  short: string;
  time?: string;
}

export function saveStatusView(save: SaveState): SaveStatusView {
  switch (save.state) {
    case 'idle': return { tone: 'info', text: 'Nessuna modifica da salvare', short: 'Nessuna modifica' };
    case 'dirty': return { tone: 'warning', text: 'Modifiche non salvate', short: 'Non salvato' };
    case 'saving': return { tone: 'info', text: 'Salvataggio…', short: 'Salvataggio…' };
    case 'failed': return { tone: 'danger', text: 'Non salvato', short: 'Non salvato' };
    case 'saved': {
      const time = formatClock(save.at);
      return save.offline
        ? { tone: 'offline', text: `Salvato offline · ${time}`, short: 'Salvato offline', time }
        : { tone: 'success', text: `Salvato sul dispositivo · ${time}`, short: 'Salvato qui', time };
    }
  }
}
