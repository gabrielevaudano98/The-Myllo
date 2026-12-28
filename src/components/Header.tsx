import { listUploads } from '../services/localStore';
import { discardConflictingEdit, getReplayStatus, queueStatus, processQueue, retryQueueEntry } from '../services/offline';
import { useAuth } from '../hooks/useAuth';
import React from 'react';
import { AlertCircle, CheckCircle2, Clock3, CloudOff, RefreshCw } from 'lucide-react';
import { AppNav, navSections } from './AppNav';
import { SignOutButton } from './SignOutButton';
import type { Section } from '../navigation/routes';
import { Brand } from './Brand';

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
  /** Photos waiting in the upload queue (#61): part of the same text, never a badge of their own. */
  photos: number;
};

function initialView(userId: string | null): SyncView {
  return {
    userId, online: navigator.onLine, read: { kind: 'checking' },
    replay: { state: 'idle', lastConfirmedAt: null }, lastReadAt: null, retrying: false, photos: 0,
  };
}

const waitingLabel = (count: number, photos = 0) => {
  const edits = count === 1 ? '1 modifica' : `${count} modifiche`;
  const pics = photos === 1 ? '1 foto' : `${photos} foto`;
  return `${count && photos ? `${edits} e ${pics}` : photos ? pics : edits} da sincronizzare.`;
};
const operationLabels: Record<string, string> = {
  createClient: 'Nuovo cliente', updateClient: 'Modifica cliente', deleteClient: 'Eliminazione cliente',
  createQuote: 'Nuovo preventivo', updateQuote: 'Modifica preventivo', deleteQuote: 'Eliminazione preventivo',
  upsertCompanySettings: 'Impostazioni aziendali',
  restoreClient: 'Ripristino cliente', restoreQuote: 'Ripristino preventivo',
  purgeClient: 'Eliminazione definitiva cliente', purgeQuote: 'Eliminazione definitiva preventivo',
};
const blockReasonLabels: Record<string, string> = {
  validation: 'dati non accettati dal server', forbidden: 'operazione non autorizzata',
  'not-found': 'elemento non più presente sul server', conflict: 'in conflitto con i dati sul server',
  rejected: 'rifiutata dal server',
};
// Conflicts are explicit choices, never a plain retry (#29, #30).
type BlockedOp = { type: string; revisionConflict?: true; contentConflict?: true };
export function conflictChoice(op: BlockedOp): { text: string; mine: string; theirs: string } | null {
  if (op.contentConflict) return {
    text: 'un salvataggio precedente è arrivato sul server senza conferma e lì il contenuto ora è diverso',
    mine: 'Sovrascrivi con la mia versione', theirs: 'Usa la versione del server',
  };
  if (!op.revisionConflict) return null;
  if (op.type.startsWith('purge')) return {
    text: 'ripristinato su un altro dispositivo dopo che lo hai eliminato definitivamente',
    mine: 'Elimina comunque', theirs: 'Mantieni il ripristino',
  };
  if (op.type.startsWith('delete')) return {
    text: 'modificato su un altro dispositivo dopo l’ultima sincronizzazione',
    mine: 'Elimina comunque', theirs: 'Mantieni la versione del server',
  };
  return {
    text: 'modificato anche su un altro dispositivo dopo l’ultima sincronizzazione',
    mine: 'Sovrascrivi con la mia versione', theirs: 'Usa la versione del server',
  };
}
const syncErrorLabel = (reason?: string) => {
  if (reason === 'blocked') return 'Alcune modifiche sono state rifiutate dal server. Restano sul dispositivo.';
  if (reason === 'unauthorized' || reason === 'session') return 'Sessione non verificata. Le modifiche restano sul dispositivo.';
  if (reason === 'lock-unavailable') return 'Non è possibile coordinare la sincronizzazione in questo browser. Le modifiche restano sul dispositivo.';
  if (reason === 'queue-read') return 'Impossibile leggere la coda locale.';
  return 'Sincronizzazione non riuscita. Le modifiche in attesa sono conservate sul dispositivo.';
};

function syncPresentation(view: SyncView) {
  const { read, online, replay, photos } = view;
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
    state: 'offline', text: read.count || photos ? `Sei offline. ${waitingLabel(read.count, photos)} Le modifiche restano sul dispositivo.` : 'Sei offline. Le modifiche restano sul dispositivo fino alla riconnessione.', Icon: CloudOff,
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
    state: 'pending', Icon: Clock3, held: true,
    text: `Il server chiede di attendere. Nuovo tentativo non prima del ${timeFormatter.format(read.serverRetryAt)}. Le modifiche restano sul dispositivo.`,
    ...(read.manualSendable ? { action: 'Sincronizza le altre' } : {}),
  };
  if (replay.state === 'error') return { state: 'sync-error', text: syncErrorLabel(replay.reason), Icon: AlertCircle, action: 'Riprova sincronizzazione' };
  if (replay.state === 'syncing') return { state: 'syncing', text: 'Sincronizzazione in corso…', Icon: RefreshCw };
  if (read.count || photos) return { state: 'pending', text: waitingLabel(read.count, photos), Icon: RefreshCw, action: 'Sincronizza ora' };
  // Nothing waits on this device. This is a claim about the local outbox only,
  // never about freshness of the remote archive ("dati aggiornati").
  return { state: 'confirmed', text: 'Sincronizzato', Icon: CheckCircle2 };
}

const timeFormatter = new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeStyle: 'short' });
// The icon appears only when something is wrong. Edits waiting for their turn are
// normal work and stay quiet too, unless the server holds them or they are still
// waiting after STALLED_AFTER_MS: then they may not be leaving this device.
const quietStates = new Set(['confirmed', 'unknown', 'syncing', 'pending']);
const STALLED_AFTER_MS = 120_000;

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
        const photos = (await listUploads(userId).catch(() => [])).filter(upload => upload.status !== 'done').length;
        if (!disposed && current === revision) {
          update({ online: navigator.onLine, read: { kind: 'known', ...status }, replay: getReplayStatus(userId), lastReadAt: Date.now(), photos });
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
  const [stalled, setStalled] = React.useState(false);
  React.useEffect(() => {
    setStalled(false);
    if (state !== 'pending') return;
    const timer = setTimeout(() => setStalled(true), STALLED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state, userId]);
  const quiet = quietStates.has(state) && !('held' in presentation) && !(state === 'pending' && stalled);
  const certainTitle = certainAt == null ? undefined : `${certainLabel}: ${timeFormatter.format(certainAt)}`;
  const [open, setOpen] = React.useState(false);
  // A panel the user opened stays until they close it, so a retry can show its result.
  const visible = !quiet || open;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelId = React.useId();
  // The panel closes on Escape or a press outside it, like any popover.
  React.useEffect(() => {
    if (!open) return;
    const onPointer = (event: Event) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return <header className="mast workspace-header"><div className="workspace-header-inner"><Brand/>
    {onNavigate ? <AppNav section={section} onNavigate={onNavigate}/>
      : <span className="workspace-section">{navSections.find(item => item.id === section)?.label}</span>}
  {/* Sync problems are one icon near the end of the header (sign-out is last): details and
      actions open from it (tap, click, Enter). When all is well only the live region is here. */}
  <div ref={rootRef} className="workspace-sync" data-sync-state={state} data-sync-visible={visible ? 'true' : 'false'} data-open={open ? 'true' : 'false'}>
    {visible && <button type="button" className="workspace-sync-trigger" aria-expanded={open} aria-controls={panelId}
      aria-label={['Stato della sincronizzazione', text, certainTitle].filter(Boolean).join('. ')}
      onClick={() => setOpen(value => !value)}>
      <Icon aria-hidden="true" size={18} className="workspace-sync-icon" />
      {!quiet && <span className="workspace-sync-badge" aria-hidden="true"/>}
    </button>}
    {/* Keep the live region mounted; identical messages do not create a new
        announcement. It is visually hidden: the panel repeats it for sighted users. */}
    <span className="workspace-sync-live" role="status" aria-live="polite" aria-atomic="true">{text}</span>
    {visible && <div id={panelId} className="workspace-sync-panel" role="group" aria-label="Dettagli sincronizzazione">
      <strong aria-hidden="true">{text}</strong>
      <div className="workspace-sync-detail">
        <span className="workspace-sync-time">
          {certainAt == null
            ? (quiet ? null : 'Nessuna verifica ancora.')
            : <>{certainLabel}: <time dateTime={new Date(certainAt).toISOString()}>{timeFormatter.format(certainAt)}</time></>}
        </span>
        {action && <button type="button" className="workspace-sync-retry" disabled={view.retrying} onClick={onAction}>{action}</button>}
      </div>
      {state === 'blocked' && view.read.kind === 'known' && <ul className="workspace-sync-blocked" aria-label="Modifiche rifiutate dal server">
        {view.read.blockedOperations.map(op => {
          const choice = conflictChoice(op);
          return <li key={String(op.key)}>
            <span>{operationLabels[op.type] ?? 'Modifica'}{op.label ? `: ${op.label}` : ''} — {choice?.text ?? blockReasonLabels[op.reason] ?? blockReasonLabels.rejected}</span>
            {choice ? <>
              <button type="button" className="workspace-sync-retry" disabled={view.retrying || !view.online} onClick={() => retryEntryAction.current(op.key)}>{choice.mine}</button>
              <button type="button" className="workspace-sync-retry" disabled={view.retrying} onClick={() => discardEntryAction.current(op.key)}>{choice.theirs}</button>
            </> : <button type="button" className="workspace-sync-retry" disabled={view.retrying || !view.online} onClick={() => retryEntryAction.current(op.key)}>Riprova</button>}
          </li>;
        })}
      </ul>}
    </div>}
  </div>
  {userId && <SignOutButton variant="icon" className="workspace-exit" />}
  </div>
  </header>;
}
