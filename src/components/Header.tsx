import { discardConflictingEdit, getReplayStatus, queueStatus, processQueue, retryQueueEntry } from '../services/offline';
import { useAuth } from '../hooks/useAuth';
import React from 'react';
import { AlertCircle, CheckCircle2, Clock3, CloudOff, RefreshCw } from 'lucide-react';
import { AppNav, navSections } from './AppNav';
import type { Section } from '../navigation/routes';

/* Wordmark drawn as strokes (same arch as the mark's "m"), so it looks the same on every
   platform without depending on a font, and takes its colour from the surrounding text. */
export function Brand() {
  return <div className="brand">
    <img alt="" width="40" height="40" src="/mark.svg"/>
    <svg className="brand-wordmark" viewBox="-0.5 0 96 46" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeWidth="5.5">
        <path d="M2.5 33V22a6 6 0 0 1 12 0v11m0-11a6 6 0 0 1 12 0v11"/>
        <path d="M35 13v9a6 6 0 0 0 12 0v-9m0 9v14a6 6 0 0 1-6 6h-4"/>
        <path d="M57 3v30M67.5 3v30"/>
        <circle cx="84.5" cy="23" r="7.5"/>
      </g>
    </svg>
  </div>;
}
export type WorkspaceSection = Section;

type QueueRead = { kind: 'checking' } | { kind: 'unknown' } | ({ kind: 'known' } & Awaited<ReturnType<typeof queueStatus>>);
type ReplayStatus = ReturnType<typeof getReplayStatus>;
type SyncView = {
  userId: string | null;
  online: boolean;
  read: QueueRead;
  replay: ReplayStatus;
  lastReadAt: number | null;
  retrying: boolean;
};

function initialView(userId: string | null): SyncView {
  return {
    userId, online: navigator.onLine, read: { kind: 'checking' },
    replay: { state: 'idle', lastConfirmedAt: null }, lastReadAt: null, retrying: false,
  };
}

const waitingLabel = (count: number) => count === 1 ? '1 modifica da sincronizzare.' : `${count} modifiche da sincronizzare.`;
const operationLabels: Record<string, string> = {
  createClient: 'Nuovo cliente', updateClient: 'Modifica cliente', deleteClient: 'Eliminazione cliente',
  createQuote: 'Nuovo preventivo', updateQuote: 'Modifica preventivo', deleteQuote: 'Eliminazione preventivo',
  upsertCompanySettings: 'Impostazioni aziendali',
};
const blockReasonLabels: Record<string, string> = {
  validation: 'dati non accettati dal server', forbidden: 'operazione non autorizzata',
  'not-found': 'elemento non più presente sul server', conflict: 'in conflitto con i dati sul server',
  rejected: 'rifiutata dal server',
};
const syncErrorLabel = (reason?: string) => {
  if (reason === 'blocked') return 'Alcune modifiche sono state rifiutate dal server. Restano sul dispositivo.';
  if (reason === 'unauthorized' || reason === 'session') return 'Sessione non verificata. Le modifiche restano sul dispositivo.';
  if (reason === 'lock-unavailable') return 'Non è possibile coordinare la sincronizzazione in questo browser. Le modifiche restano sul dispositivo.';
  if (reason === 'queue-read') return 'Impossibile leggere la coda locale.';
  return 'Sincronizzazione non riuscita. Le modifiche in attesa sono conservate sul dispositivo.';
};

function syncPresentation(view: SyncView) {
  const { read, online, replay } = view;
  if (read.kind === 'checking') return { state: 'unknown', text: 'Verifica in corso…', Icon: RefreshCw };
  if (read.kind === 'unknown') return { state: 'read-error', text: 'Impossibile leggere la coda locale.', Icon: AlertCircle, action: 'Riprova verifica' };
  // Quarantined outbox entries (#101) are never deleted: ask for an update.
  if (read.hasUnsupportedOperation) return {
    state: 'unsupported', Icon: AlertCircle, action: 'Aggiorna l’app', actionKind: 'reload' as const,
    text: read.quarantined === 1
      ? 'Una modifica richiede una versione più recente di Myllo ed è conservata sul dispositivo. Aggiorna l’app per sincronizzarla.'
      : `${read.quarantined} modifiche richiedono una versione più recente di Myllo e sono conservate sul dispositivo. Aggiorna l’app per sincronizzarle.`,
  };
  if (!online) return {
    state: 'offline', text: read.count ? `Sei offline. ${waitingLabel(read.count)} Le modifiche restano sul dispositivo.` : 'Sei offline. Le modifiche restano sul dispositivo fino alla riconnessione.', Icon: CloudOff,
  };
  // Rejected operations (#29) are never retried automatically: offer a selective retry.
  if (read.blocked) return {
    state: 'blocked', Icon: AlertCircle,
    ...(read.manualSendable ? { action: 'Sincronizza le altre' } : {}),
    text: read.blocked === 1
      ? 'Una modifica è stata rifiutata dal server ed è conservata sul dispositivo. Le modifiche che ne dipendono restano in attesa.'
      : `${read.blocked} modifiche sono state rifiutate dal server e sono conservate sul dispositivo. Le modifiche che ne dipendono restano in attesa.`,
  };
  if (read.serverWaiting && read.serverRetryAt !== undefined && read.serverRetryAt > Date.now() &&
    (replay.state !== 'error' || replay.reason === 'remote')) return {
    state: 'pending', Icon: Clock3,
    text: `Il server chiede di attendere. Nuovo tentativo non prima del ${timeFormatter.format(read.serverRetryAt)}. Le modifiche restano sul dispositivo.`,
    ...(read.manualSendable ? { action: 'Sincronizza le altre' } : {}),
  };
  if (replay.state === 'error') return { state: 'sync-error', text: syncErrorLabel(replay.reason), Icon: AlertCircle, action: 'Riprova sincronizzazione' };
  if (replay.state === 'syncing') return { state: 'syncing', text: 'Sincronizzazione in corso…', Icon: RefreshCw };
  if (read.count) return { state: 'pending', text: waitingLabel(read.count), Icon: Clock3, action: 'Sincronizza ora' };
  // Nothing waits on this device. This is a claim about the local outbox only,
  // never about freshness of the remote archive ("dati aggiornati").
  return { state: 'confirmed', text: 'Sincronizzato', Icon: CheckCircle2 };
}

const timeFormatter = new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeStyle: 'short' });
// States that need nothing from the user are a single small icon at the end of
// the header (details on hover/focus); the others become a full-width notice.
const quietStates = new Set(['confirmed', 'unknown', 'syncing']);

export function Header({ section, onNavigate }: { section: WorkspaceSection; onNavigate?: (section: WorkspaceSection) => void }) {
  const { userId } = useAuth();
  const [snapshot, setSnapshot] = React.useState(() => initialView(userId));
  const retryAction = React.useRef<() => void>(() => {});
  const retryEntryAction = React.useRef<(key: IDBValidKey) => void>(() => {});
  const discardEntryAction = React.useRef<(key: IDBValidKey) => void>(() => {});

  React.useEffect(() => {
    let disposed = false;
    let revision = 0;
    let retrying = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    setSnapshot(initialView(userId));

    const update = (patch: Partial<SyncView>) => {
      if (disposed) return;
      setSnapshot(previous => previous.userId === userId ? { ...previous, ...patch } : { ...initialView(userId), ...patch });
    };
    async function refresh() {
      const current = ++revision;
      update({ online: navigator.onLine, replay: getReplayStatus(userId) });
      try {
        if (!userId) return false;
        const status = await queueStatus(userId);
        if (!disposed && current === revision) {
          update({ online: navigator.onLine, read: { kind: 'known', ...status }, replay: getReplayStatus(userId), lastReadAt: Date.now() });
          clearTimeout(deadlineTimer);
          // Another tab may have recorded the deadline and then closed. The
          // remaining tab should resume automatically, subject to the same
          // exclusive lock and fresh session check as every replay. A capped
          // long timer only re-reads/reschedules; it never sends prematurely.
          const deadline = status.serverRetryAt;
          if (deadline !== undefined) deadlineTimer = setTimeout(() => {
            void (async () => {
              const readable = await refresh();
              if (readable && !disposed && navigator.onLine && Date.now() >= deadline) await processQueue(userId);
            })().catch(() => undefined);
          }, Math.min(Math.max(1, deadline - Date.now()), 2 ** 31 - 1));
          // Independent work is still replayable next to quarantined entries.
          return true;
        }
      } catch {
        if (!disposed && current === revision) update({ online: navigator.onLine, read: { kind: 'unknown' }, replay: getReplayStatus(userId) });
      }
      return false;
    }

    // Retry an uncertain local read before replay, never treating a failed read as zero.
    // The local guard coalesces repeated clicks before React can disable the control.
    retryAction.current = () => {
      if (disposed || retrying || !userId) return;
      retrying = true;
      update({ retrying: true });
      void (async () => {
        const readable = await refresh();
        // An explicit request bypasses local jitter but not a server deadline.
        if (readable && !disposed && navigator.onLine) await processQueue(userId, { manual: true });
      })().catch(() => undefined).finally(() => {
        retrying = false;
        update({ retrying: false });
        if (!disposed) void refresh();
      });
    };
    // Selective retry of one rejected operation; the queue order is unchanged.
    retryEntryAction.current = (key) => {
      if (disposed || retrying || !userId) return;
      retrying = true;
      update({ retrying: true });
      void (async () => {
        if (await retryQueueEntry(key, userId) && !disposed && navigator.onLine) await processQueue(userId, { manual: true });
      })().catch(() => undefined).finally(() => {
        retrying = false;
        update({ retrying: false });
        if (!disposed) void refresh();
      });
    };

    // #30: keep the server copy of a quote changed on another device. The
    // archive refresh then replaces the local copy once the queue is empty.
    discardEntryAction.current = (key) => {
      if (disposed || retrying || !userId) return;
      retrying = true;
      update({ retrying: true });
      void (async () => {
        if (await discardConflictingEdit(key, userId) && !disposed) window.dispatchEvent(new Event('myllo:archive-stale'));
      })().catch(() => undefined).finally(() => {
        retrying = false;
        update({ retrying: false });
        if (!disposed) void refresh();
      });
    };

    const refreshEvent = () => { void refresh(); };
    const events = ['online', 'offline', 'myllo:queue'];
    events.forEach(name => window.addEventListener(name, refreshEvent));
    refreshEvent();
    return () => {
      disposed = true;
      clearTimeout(deadlineTimer);
      retryAction.current = () => {};
      retryEntryAction.current = () => {};
      discardEntryAction.current = () => {};
      events.forEach(name => window.removeEventListener(name, refreshEvent));
    };
  }, [userId]);

  // Never paint a previous account's count, timestamp or retry state while its
  // async IDB read is being superseded by a change of identity.
  const view = snapshot.userId === userId ? snapshot : initialView(userId);
  const presentation = syncPresentation(view);
  const { state, text, Icon, action } = presentation;
  const onAction = 'actionKind' in presentation && presentation.actionKind === 'reload'
    // A reload fetches the current build; the outbox stays in IndexedDB.
    ? () => window.location.reload()
    : () => retryAction.current();
  const certainAt = view.replay.lastConfirmedAt ?? view.lastReadAt;
  const certainLabel = view.replay.lastConfirmedAt != null ? 'Ultima sincronizzazione riuscita' : 'Ultima verifica';
  const quiet = quietStates.has(state);
  const certainTitle = certainAt == null ? undefined : `${certainLabel}: ${timeFormatter.format(certainAt)}`;
  return <header className="mast workspace-header"><div className="workspace-header-inner"><Brand/>
    {onNavigate ? <AppNav section={section} onNavigate={onNavigate}/>
      : <span className="workspace-section">{navSections.find(item => item.id === section)?.label}</span>}
  <div className="workspace-sync" data-sync-state={state} data-sync-tone={quiet ? 'quiet' : 'notice'}
    {...(quiet ? { tabIndex: 0, role: 'group', 'aria-label': [text, certainTitle].filter(Boolean).join('. ') } : {})}>
    {/* Quiet states show only an icon; this visual tooltip repeats the status
        on hover/focus. Screen readers read the live region and time below. */}
    {quiet && <span className="workspace-sync-tooltip" aria-hidden="true">
      <strong>{text}</strong>{certainTitle && <span>{certainTitle}</span>}
    </span>}
    <div className="workspace-sync-message">
      <Icon aria-hidden="true" size={quiet ? 16 : 18} className="workspace-sync-icon" />
      {/* Keep the live region mounted; identical messages do not create a new
          announcement. Timestamp and retry control deliberately live outside it. */}
      <span role="status" aria-live="polite" aria-atomic="true">{text}</span>
    </div>
    <div className="workspace-sync-detail">
      <span className="workspace-sync-time">
        {certainAt == null
          ? (quiet ? null : 'Nessuna verifica ancora.')
          : quiet
            ? <>{certainLabel}: <time dateTime={new Date(certainAt).toISOString()}>{timeFormatter.format(certainAt)}</time></>
            : <>{certainLabel}: <time dateTime={new Date(certainAt).toISOString()}>{timeFormatter.format(certainAt)}</time></>}
      </span>
      {action && <button type="button" className="workspace-sync-retry" disabled={view.retrying} onClick={onAction}>{action}</button>}
    </div>
    {state === 'blocked' && view.read.kind === 'known' && <ul className="workspace-sync-blocked" aria-label="Modifiche rifiutate dal server">
      {view.read.blockedOperations.map(op => <li key={String(op.key)}>
        <span>{operationLabels[op.type] ?? 'Modifica'}{op.label ? `: ${op.label}` : ''} — {op.revisionConflict ? 'modificato anche su un altro dispositivo dopo l’ultima sincronizzazione' : blockReasonLabels[op.reason] ?? blockReasonLabels.rejected}</span>
        {op.revisionConflict ? <>
          <button type="button" className="workspace-sync-retry" disabled={view.retrying || !view.online} onClick={() => retryEntryAction.current(op.key)}>Sovrascrivi con la mia versione</button>
          <button type="button" className="workspace-sync-retry" disabled={view.retrying} onClick={() => discardEntryAction.current(op.key)}>Usa la versione del server</button>
        </> : <button type="button" className="workspace-sync-retry" disabled={view.retrying || !view.online} onClick={() => retryEntryAction.current(op.key)}>Riprova</button>}
      </li>)}
    </ul>}
  </div>
  </div>
  </header>;
}
