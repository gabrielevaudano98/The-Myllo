import { normalizeCustomerName, validCustomerName } from '../domain/customer';
import { creationStamp } from '../domain/quote';
import toast from 'react-hot-toast';
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { Client, ClientInfo, Quote, CompanySettings, QuoteType } from '../../types';
import * as remoteDb from '../services/db';
import * as offline from '../services/offline';
import { cacheQuoteDetail, fetchCompleteArchive, quoteIndexAvailable, readLocalArchiveState, readLocalQuoteIndex, readQuoteDetail } from '../services/archiveSnapshot';
import { isQuoteShell, withIndexShells } from '../domain/quoteIndex';
import { SUPPORTED_QUOTE_SCHEMA_VERSION } from '../services/contracts/records';
import type { QuoteDetailOutcome } from './useQuoteDetail';
import { useAuth } from './useAuth';
import { DEFAULT_SETTINGS, DEFAULT_SAVED_MODULES } from '../constants/defaults';
import { logger } from '../services/logger';
import { quoteRevision } from '../domain/quoteRevision';
import { createDeferredDeletions, UNDO_WINDOW_MS } from '../domain/deferredDeletion';
import { deletedClientNotice, deletedQuoteNotice } from '../domain/deleteConfirmation';
import { quoteLabel } from '../domain/quote';
import { showUndoToast } from '../components/UndoToast';
import { clearQuoteConflict, getQuoteConflict, reportQuoteConflict } from './useQuoteConflict';

type ArchiveError = 'unavailable' | 'blocked' | 'version-changed';

function classifyArchiveError(error: unknown): ArchiveError {
  if (error instanceof Error && error.message === 'OFFLINE_DB_BLOCKED') return 'blocked';
  if (error instanceof Error && (error.name === 'VersionError' || error.message === 'OFFLINE_DB_VERSION_CHANGED')) return 'version-changed';
  return 'unavailable';
}

/** Local archive (#58a): stored documents plus shells of the indexed quotes not stored on the device. */
async function loadLocalArchive(userId: string | null | undefined): Promise<Client[]> {
  const cached: Client[] = await offline.getAllClientsWithQuotes(userId);
  if (!userId) return cached;
  const index = await readLocalQuoteIndex(userId).catch(() => []);
  return withIndexShells(cached, index, SUPPORTED_QUOTE_SCHEMA_VERSION);
}

const UNDO_TOO_LATE = 'Eliminazione già confermata: non si può più annullare.';

export const useClientData = (onSettingsLoaded: (s: CompanySettings) => void, allowArchiveRefresh = true) => {
  const { isAuthenticated, userId } = useAuth();

  const [dataError, setDataError] = useState<ArchiveError | null>(null);
  const [storageUpdateRequired, setStorageUpdateRequired] = useState(false);
  const [attempt, retry] = useState(0);
  const opening = useRef(true);
  const retryData = () => {
    // React state/render is asynchronous; two clicks must share one retry.
    if (opening.current) return;
    opening.current = true;
    setDataError(null);
    setIsDataLoading(true);
    retry(value => value + 1);
  };
  const revision = useRef(0);
  const refreshGate = useRef({ allowed: allowArchiveRefresh });
  // The committed screen can change while a remote read is in flight. Cancel
  // its authority even when the editor opens and closes before it resolves.
  useLayoutEffect(() => {
    if (refreshGate.current.allowed !== allowArchiveRefresh) {
      refreshGate.current = { allowed: allowArchiveRefresh };
    }
  }, [allowArchiveRefresh]);
  const [clients, setClients] = useState<Client[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);
  const clientsRef = useRef(clients);
  clientsRef.current = clients;
  // #50: confirmed deletions wait out an undo window before they reach the
  // durable outbox. Until then the record stays in IndexedDB and is merely
  // hidden here (`client:<id>` / `quote:<id>`), so every reload path (archive
  // refresh, another tab) keeps honouring the pending deletion and Undo needs
  // no write at all.
  const deferred = useRef(createDeferredDeletions()).current;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const setHiddenKey = useCallback((key: string, on: boolean) => setHidden(prev => {
    if (prev.has(key) === on) return prev;
    const next = new Set(prev);
    if (on) next.add(key); else next.delete(key);
    return next;
  }), []);
  const visibleClients = useMemo(() => hidden.size === 0 ? clients : clients
    .filter(c => !hidden.has(`client:${c.info.id}`))
    .map(c => c.quotes.some(q => hidden.has(`quote:${q.id}`)) ? { ...c, quotes: c.quotes.filter(q => !hidden.has(`quote:${q.id}`)) } : c),
  [clients, hidden]);
  // A page which is hidden or closing must not leave the user's confirmed
  // intent ambiguous: commit now. If the commit does not finish before the
  // page dies, the record is still stored and simply reappears (never lost).
  useEffect(() => {
    const flush = () => { void deferred.flush(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [deferred, userId]);
  // A send refused because the server copy differs (#73) asks for a fresh
  // archive. It is applied only once no editor/form holds the screen.
  const staleArchive = useRef(false);
  const resumeRef = useRef<(() => void) | null>(null);
  // #30: revision of each quote as this tab last loaded or saved it. A save
  // presents it, so a copy changed meanwhile by another tab (or by an archive
  // refresh that tab ran) is reported as a conflict, never overwritten.
  const baselines = useRef(new Map<string, string>());
  const resetBaselines = (list: Client[]) => {
    const next = new Map<string, string>();
    for (const client of list) for (const quote of client.quotes) {
      // A shell (#58a) has no content: its baseline is set when the document is read.
      if (isQuoteShell(quote)) continue;
      const revision = quoteRevision(quote);
      if (revision) next.set(quote.id, revision);
    }
    baselines.current = next;
  };
  // Another tab changed local documents while a form held the screen.
  const staleLocal = useRef(false);
  const localReloadRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onVersionChange = () => setStorageUpdateRequired(true);
    window.addEventListener('myllo:offline-versionchange', onVersionChange);
    return () => window.removeEventListener('myllo:offline-versionchange', onVersionChange);
  }, []);

  useEffect(() => {
    let mounted = true;
    let suspensionEpoch = 0;
    const ownership = offline.acquireUserScope(isAuthenticated && userId ? userId : undefined);
    opening.current = true;
    const fail = (error?: unknown) => {
      if (!mounted) return;
      mounted = false;
      clearTimeout(timeout);
      opening.current = false;
      setDataError(classifyArchiveError(error));
      setIsDataLoading(false);
    };
    const timeout = setTimeout(() => fail(), 22000);

    const fetchRemoteAndPersist = async (initial = false) => {
      if (!mounted || !isAuthenticated || !userId || !navigator.onLine) return null;
      const epoch = suspensionEpoch;
      try {
        // A zero-length queue alone does not establish a fresh session or an
        // acknowledged replay. The offline engine verifies the identity and
        // coordinates all replay callers (including scheduled saves/retries).
        if (await offline.processQueue(userId) !== 'confirmed' || !mounted || !navigator.onLine) return null;
        // Resume sends durable operations even while editing, but never
        // replaces an active customer/quote/settings form with server data.
        const gate = refreshGate.current;
        const version = revision.current;
        const isCurrent = () => mounted && navigator.onLine && version === revision.current &&
          (initial || (epoch === suspensionEpoch && document.visibilityState === 'visible' && gate.allowed && gate === refreshGate.current));
        if (!isCurrent()) return null;
        // #58 C2: once the session is verified, the schema probe and the company settings go out
        // together with the archive read. Settings are applied after the archive, as before: the
        // revision is taken before the read, so a local edit meanwhile still wins.
        const indexProbe = quoteIndexAvailable(userId);
        indexProbe.catch(() => undefined);
        const settingsRevision = offline.getSettingsRevision();
        const settingsRead = remoteDb.getCompanySettings(userId);
        settingsRead.catch(() => undefined);
        let token = await offline.getSnapshotToken(userId);
        if (token === null || !isCurrent()) return null;
        // Every page must be read and the end of each list proven (#110).
        // A failed or missing page throws here: the local archive is kept.
        // #58a: with migration 0010 the lists come from the index; the device
        // state says which stored documents are still current.
        const local = await indexProbe.catch(() => quoteIndexAvailable(userId))
          ? await readLocalArchiveState(userId, await offline.getAllClientsWithQuotes(userId))
          : undefined;
        if (!isCurrent()) return null;
        const archive = await fetchCompleteArchive(userId, undefined, local);
        const remoteClients = archive.clients;
        if (!isCurrent()) return null;
        // Local writes and the outbox commit atomically. Do not expose a
        // remote result which failed to commit to the durable local cache.
        try {
          if (!await offline.replaceClientsAndQuotes(archive, userId, isCurrent, token)) return null;
          token++;
        } catch (e) {
          logger.warn('clientdata.failed_to_persist_remote_clients_locally', { error: e });
          return null;
        }
        if (!isCurrent() || await offline.getSnapshotToken(userId) !== token || !isCurrent()) return null;
        // Also ensure company settings persisted. Recheck the screen and
        // settings revision after the read so an editor is never reset.
        try {
          let remoteSettings = await settingsRead;
          if (!remoteSettings) {
            remoteSettings = { ...DEFAULT_SETTINGS, savedModules: [...DEFAULT_SAVED_MODULES] };
          }
          if (isCurrent() && await offline.cacheSettingsIfQueueEmpty(remoteSettings, userId, settingsRevision, token, isCurrent)) {
            token++;
            if (isCurrent() && await offline.getSnapshotToken(userId) === token && isCurrent() &&
              settingsRevision === offline.getSettingsRevision()) onSettingsLoaded(remoteSettings);
          }
        } catch (e) {
          logger.warn('clientdata.failed_to_persist_remote_settings_locally', { error: e });
        }
        if (!isCurrent() || await offline.getSnapshotToken(userId) !== token) return null;
        return isCurrent() ? { clients: remoteClients, isCurrent } : null;
      } catch (e) {
        logger.warn('clientdata.remote_fetch_failed', { error: e });
        return null;
      }
    };

    const initialize = async () => {
      setIsDataLoading(true);
      await ownership.ready;
      if (!mounted) return;
      await offline.initDB(userId);
      if (!mounted) return;
      const readLocal = async () => {
        const [cached, settings, pending] = await Promise.all([
          loadLocalArchive(userId), offline.getSettings(userId), offline.pendingCount(userId),
        ]);
        return { cached, settings, pending, local: cached.length > 0 || !!settings || pending > 0 };
      };
      const show = ({ cached, settings }: Awaited<ReturnType<typeof readLocal>>) => {
        resetBaselines(cached);
        setClients(cached);
        if (settings) onSettingsLoaded(settings);
      };

      // #58 C2: on the archive screens (Home, customers, quotes) what this device already holds is
      // shown at once and the server copy follows. Only this identity's own archive (per-user
      // database); a provisional identity's remote read is still verified first (processQueue).
      // An empty device waits for the server, so a failed first fetch is never shown as an empty
      // customer archive. An editor or form opened by its address still waits for the server
      // copy first, so a change made elsewhere is caught before editing (#30).
      const early = refreshGate.current.allowed ? await readLocal() : null;
      if (!mounted) return;
      if (early?.local) {
        show(early);
        clearTimeout(timeout);
        opening.current = false;
        setIsDataLoading(false);
      }

      // With the archive on screen, the refresh obeys the same gate as a resume: it never
      // replaces the list under an open editor or form, nor after a local write meanwhile.
      const snapshot = await fetchRemoteAndPersist(!early?.local);
      if (!mounted) return;
      if (snapshot?.isCurrent()) {
        resetBaselines(snapshot.clients);
        setClients(snapshot.clients);
      } else if (early?.local) {
        // Skipped because an editor opened meanwhile: refresh once the screen is released.
        if (!refreshGate.current.allowed) staleArchive.current = true;
        else if (navigator.onLine && !early.pending && document.visibilityState === 'visible') {
          toast('Archivio locale aperto. Sincronizzazione non disponibile.', { id: 'local-archive' });
        }
      } else {
        const fallback = await readLocal();
        if (!mounted) return;
        // Never present a failed first fetch as an empty customer archive.
        if (!fallback.local) return fail();
        show(fallback);
        if (navigator.onLine && !fallback.pending) toast('Archivio locale aperto. Sincronizzazione non disponibile.', { id: 'local-archive' });
      }
      clearTimeout(timeout);
      opening.current = false;
      setIsDataLoading(false);
    };

    // One lifecycle coordinator for online, pageshow, focus and visibility.
    // Mobile browsers often emit several of these on the same wake-up. A
    // short event window plus an in-flight guard coalesces them with the
    // initialization and offline engine. Do not re-mount/loading-reset the
    // workspace during the refresh.
    const initialized = initialize();
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    let resumeQueued = false;
    let resumeEpoch = suspensionEpoch;
    let resumeAgain = false;
    const canResume = () => mounted && isAuthenticated && Boolean(userId) &&
      navigator.onLine && document.visibilityState === 'visible';
    const handleResume = () => {
      if (!canResume()) return;
      if (resumeQueued) {
        // A genuine second suspension during an in-flight read requires a
        // subsequent pass, unlike the multiple events of one wake-up.
        if (resumeEpoch !== suspensionEpoch) resumeAgain = true;
        return;
      }
      resumeQueued = true;
      resumeEpoch = suspensionEpoch;
      resumeTimer = setTimeout(() => {
        void initialized.then(async () => {
          if (!canResume()) return;
          resumeEpoch = suspensionEpoch;
          resumeAgain = false;
          // fetchRemoteAndPersist always replays; the gate above prevents
          // remote reads/cache replacement when a form is open.
          const snapshot = await fetchRemoteAndPersist();
          if (snapshot?.isCurrent()) { resetBaselines(snapshot.clients); setClients(snapshot.clients); }
        }).catch(error => {
          logger.warn('clientdata.resume_sync_failed', { error: error });
        }).finally(() => {
          resumeQueued = false;
          if (resumeAgain) {
            resumeAgain = false;
            handleResume();
          }
        });
      }, 100);
    };
    resumeRef.current = handleResume;
    const onStale = () => {
      if (!mounted || !userId) return;
      if (navigator.onLine) offline.scheduleSync(userId);
      staleArchive.current = true;
      if (refreshGate.current.allowed) {
        staleArchive.current = false;
        handleResume();
      }
    };
    // #30: another tab of this account staged, deleted or refreshed documents.
    // Reload this tab's copy from the account's IDB, but never under an open
    // editor/form: there the save-time revision check reports the conflict,
    // and the list is reloaded once the screen is released.
    let localRunning = false;
    let localAgain = false;
    const reloadLocal = async () => {
      if (!mounted || !userId) return;
      if (localRunning) { localAgain = true; return; }
      localRunning = true;
      try {
        await initialized;
        for (let attempt = 0; attempt < 3 && mounted; attempt++) {
          localAgain = false;
          if (!refreshGate.current.allowed) { staleLocal.current = true; return; }
          const version = revision.current;
          const cached: Client[] = await loadLocalArchive(userId);
          if (!mounted) return;
          if (!refreshGate.current.allowed) { staleLocal.current = true; return; }
          if (version !== revision.current || localAgain) continue;
          staleLocal.current = false;
          resetBaselines(cached);
          // Server-only read-only records are not cached locally: keep them.
          setClients(prev => {
            const unreadable = new Map(prev.map(c => [c.info.id, c.unreadableQuotes]));
            return cached.map(c => unreadable.get(c.info.id)?.length ? { ...c, unreadableQuotes: unreadable.get(c.info.id) } : c);
          });
          return;
        }
        staleLocal.current = true;
      } catch (error) {
        logger.warn('clientdata.local_reload_failed', { error });
      } finally {
        localRunning = false;
      }
    };
    // Coalesce the bursts of an autosaving editor in the other tab.
    let localTimer: ReturnType<typeof setTimeout> | undefined;
    const onRecordsChanged = () => {
      clearTimeout(localTimer);
      localTimer = setTimeout(() => { void reloadLocal(); }, 250);
    };
    localReloadRef.current = onRecordsChanged;
    window.addEventListener('myllo:records-changed', onRecordsChanged);
    const onSuspended = () => { suspensionEpoch++; };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleResume();
      else onSuspended();
    };
    void initialized.catch(fail);
    window.addEventListener('offline', onSuspended);
    window.addEventListener('myllo:archive-stale', onStale);
    window.addEventListener('online', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mounted = false;
      clearTimeout(timeout);
      clearTimeout(resumeTimer);
      window.removeEventListener('offline', onSuspended);
      window.removeEventListener('myllo:archive-stale', onStale);
      window.removeEventListener('myllo:records-changed', onRecordsChanged);
      clearTimeout(localTimer);
      if (localReloadRef.current === onRecordsChanged) localReloadRef.current = null;
      clearQuoteConflict();
      if (resumeRef.current === handleResume) resumeRef.current = null;
      window.removeEventListener('online', handleResume);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);
      // Account loss and logout unmount Workspace. Revoke its replay scope;
      // an outdated cleanup cannot release a newer same-account owner.
      void offline.releaseUserScope(ownership.generation).catch(() => undefined);
    };
  }, [isAuthenticated, userId, onSettingsLoaded, attempt]);

  useEffect(() => {
    if (!allowArchiveRefresh) return;
    if (staleLocal.current) localReloadRef.current?.();
    if (!staleArchive.current) return;
    staleArchive.current = false;
    resumeRef.current?.();
  }, [allowArchiveRefresh]);

  // Server numbering is asynchronous: apply only the acknowledged number,
  // never a stale copy of the complete quote.
  useEffect(() => {
    const onNumber = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; quoteId: string; quoteNumber: string }>).detail;
      if (!detail || detail.userId !== userId) return;
      setClients(prev => prev.map(client => ({ ...client, quotes: client.quotes.map(quote =>
        quote.id === detail.quoteId ? { ...quote, quoteNumber: detail.quoteNumber } : quote) })));
    };
    window.addEventListener('myllo:quote-number', onNumber);
    return () => window.removeEventListener('myllo:quote-number', onNumber);
  }, [userId]);

  // The number event is dispatched only in the tab that replayed the creation.
  // Every queue change (including the cross-tab invalidation) reconciles quotes
  // still shown without a number with the acknowledged local copy, so list,
  // editor and PDF show the same server-assigned number in every tab (#74).
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    let active = true;
    let running = false;
    let again = false;
    const reconcile = async () => {
      if (running) { again = true; return; }
      running = true;
      try {
        do {
          again = false;
          const missing = clientsRef.current.flatMap(c => c.quotes.filter(q => !q.quoteNumber).map(q => q.id));
          if (!missing.length) break;
          const numbers = await offline.getQuoteNumbers(userId, missing).catch(() => new Map<string, string>());
          if (!active) return;
          if (numbers.size) setClients(prev => prev.map(client => client.quotes.some(q => !q.quoteNumber && numbers.has(q.id))
            ? { ...client, quotes: client.quotes.map(q => !q.quoteNumber && numbers.has(q.id) ? { ...q, quoteNumber: numbers.get(q.id) } : q) }
            : client));
        } while (again && active);
      } finally { running = false; }
    };
    const onQueue = () => { void reconcile(); };
    window.addEventListener('myllo:queue', onQueue);
    return () => { active = false; window.removeEventListener('myllo:queue', onQueue); };
  }, [isAuthenticated, userId]);

  // Keep the customer and its pending mutation durable before navigating.
  const handleCreateClient = useCallback(async (info: ClientInfo) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    if (!validCustomerName(info.name)) throw new Error('Nome cliente obbligatorio');
    info = { ...info, name: normalizeCustomerName(info.name) };
    revision.current++;
    // Reuse the attempt identity so a retry replaces the staged command instead of
    // creating a second customer; homonyms keep different IDs.
    const id = info.id || crypto.randomUUID();
    const client: ClientInfo = { ...info, id, createdAt: info.createdAt || new Date().toISOString(), pdfLanguage: info.pdfLanguage || 'it' };
    await offline.stageClient(client, 'createClient', userId);
    setClients(prev => prev.some(c => c.info.id === id)
      ? prev.map(c => c.info.id === id ? { ...c, info: client } : c)
      : [{ info: client, quotes: [] }, ...prev]);
    if (navigator.onLine) offline.scheduleSync(userId);
    return client;
  }, [isAuthenticated, userId]);

  const handleUpdateClient = useCallback(async (info: ClientInfo) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    if (!validCustomerName(info.name)) throw new Error('Nome cliente obbligatorio');
    info = { ...info, name: normalizeCustomerName(info.name) };
    revision.current++;
    await offline.stageClient(info, 'updateClient', userId);
    setClients(prev => prev.map(c => c.info.id === info.id ? { ...c, info } : c));
    if (navigator.onLine) offline.scheduleSync(userId);
  }, [isAuthenticated, userId]);

  // Delete client (and, with it, its quotes): hidden at once, staged when the undo window ends.
  const handleDeleteClient = useCallback(async (clientId: string) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    const client = clientsRef.current.find(c => c.info.id === clientId);
    if (!client) return;
    const key = `client:${clientId}`;
    const scheduled = deferred.schedule(key, async () => {
      // Committed (window ended or page hidden): the Annulla toast would now do nothing.
      toast.dismiss(key);
      try {
        revision.current++;
        await offline.stageDeleteClient(clientId, userId);
        setClients(prev => prev.filter(c => c.info.id !== clientId));
        if (navigator.onLine) offline.scheduleSync(userId);
      } catch (error) {
        logger.warn('clientdata.delete_client_failed', { error });
        toast.error('Eliminazione non riuscita: il cliente è stato ripristinato.', { id: `${key}-failed`, duration: 8000 });
      } finally {
        setHiddenKey(key, false);
      }
    });
    if (!scheduled) return;
    revision.current++;
    setHiddenKey(key, true);
    showUndoToast(key, deletedClientNotice(client.info.name), () => {
      if (deferred.undo(key)) { revision.current++; setHiddenKey(key, false); }
      else toast.error(UNDO_TOO_LATE, { id: `${key}-late`, duration: 6000 });
    }, UNDO_WINDOW_MS, 'Altre azioni per ' + client.info.name);
  }, [deferred, isAuthenticated, setHiddenKey, userId]);

  // Create quote
  const handleCreateQuote = useCallback(async (clientId: string, type: QuoteType = QuoteType.INTERNI, subject?: string, language?: string, extra?: Partial<Quote>) => {
    if (!isAuthenticated || !userId) throw new Error("OFFLINE_SCOPE_CHANGED");
    revision.current++;
    const quote: Quote = {
      id: crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 11),
      ...creationStamp(),
      type,
      rooms: [],
      discount: 0,
      totalCost: 0,
      subject: subject ? subject.trim().slice(0, 55) : undefined,
      customModules: [],
      pdfLanguage: language || (clients.find(c => c.info.id === clientId)?.info.pdfLanguage) || 'it',
    };

    if (type === QuoteType.ESTERNI || type === QuoteType.GENERICA) {
      quote.workItems = [];
      if (type === QuoteType.ESTERNI) quote.externalArea = 0;
    }
    // 0.0.4: template body (#54) and «Documento e condizioni» (#59). Nothing set = exactly as in 0.0.3.
    if (extra) for (const [key, value] of Object.entries(extra)) if (value !== undefined) (quote as unknown as Record<string, unknown>)[key] = structuredClone(value);

    await offline.stageNewQuote(clientId, quote, userId);
    const created = quoteRevision(quote);
    if (created) baselines.current.set(quote.id, created);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: [quote, ...c.quotes] } : c));
    if (navigator.onLine) offline.scheduleSync(userId);

    return quote;
  }, [clients, isAuthenticated, userId]);

  // Update quote
  const handleUpdateQuote = useCallback(async (clientId: string, updatedQuote: Quote) => {
    revision.current++;
    if (!isAuthenticated || !userId) {
      toast.error('Sessione non disponibile. Riprova dopo aver effettuato l’accesso.');
      return false;
    }
    // #58a: a list row without its document is never saved over the document.
    if (isQuoteShell(updatedQuote)) {
      logger.warn('clientdata.shell_save_refused');
      toast.error('Il preventivo non è ancora stato caricato: le modifiche non sono state salvate.', { id: 'shell-save', duration: 8000 });
      return false;
    }
    // A conflict waits for the user's decision: refuse further saves quietly
    // (the editor shows the choice), unless they chose to overwrite.
    const conflict = getQuoteConflict(updatedQuote.id);
    if (conflict && !conflict.overwrite) return false;
    const expected = conflict?.overwrite ? conflict.current : baselines.current.get(updatedQuote.id);
    try {
      await offline.stageQuote(clientId, updatedQuote, userId, expected);
    } catch (error) {
      if (error instanceof offline.QuoteConflictError) {
        reportQuoteConflict({ quoteId: updatedQuote.id, current: error.current, deleted: error.deleted });
        toast.error(error.deleted
          ? 'Questo preventivo è stato eliminato in un’altra scheda. Le modifiche non sono state salvate.'
          : 'Questo preventivo è stato modificato in un’altra scheda o da un aggiornamento. Le modifiche non sono state salvate: scegli quale versione tenere.',
        { id: 'quote-conflict', duration: 10000 });
        return false;
      }
      // The session ended during the write: the editor keeps the edit for this account (#4).
      if (error instanceof Error && error.message === 'OFFLINE_SCOPE_CHANGED') return false;
      toast.error(error instanceof offline.StorageFullError ? error.message : 'Salvataggio sul dispositivo non riuscito. Verifica lo spazio libero prima di uscire.', {id: 'save-failed', duration: 10000});
      return false;
    }
    const saved = quoteRevision(updatedQuote);
    if (saved) baselines.current.set(updatedQuote.id, saved);
    if (conflict) clearQuoteConflict(updatedQuote.id);
    setClients(prev => prev.map(c => c.info.id === clientId
      ? { ...c, quotes: c.quotes.map(q => q.id === updatedQuote.id ? { ...updatedQuote, quoteNumber: q.quoteNumber ?? updatedQuote.quoteNumber } : q) } : c));
    if (navigator.onLine) offline.scheduleSync(userId);
    return true;
  }, [isAuthenticated, userId]);

  // #58a: read the document of a list row (shell) and keep it on the device.
  // Concurrent requests for the same quote share one read.
  const detailLoads = useRef(new Map<string, Promise<QuoteDetailOutcome>>());
  // Documents just read, for who needs them before the next render.
  const readDocuments = useRef(new Map<string, Quote>());
  const loadQuoteDetail = useCallback((clientId: string, quoteId: string): Promise<QuoteDetailOutcome> => {
    const current = clientsRef.current.find(c => c.info.id === clientId)?.quotes.find(q => q.id === quoteId);
    if (current && !isQuoteShell(current)) return Promise.resolve('ready');
    if (!current) return Promise.resolve('missing');
    if (!isAuthenticated || !userId) return Promise.resolve('error');
    if (!navigator.onLine) return Promise.resolve('offline');
    const running = detailLoads.current.get(quoteId);
    if (running) return running;
    const load = (async (): Promise<QuoteDetailOutcome> => {
      const detail = await readQuoteDetail(userId, quoteId);
      if (!detail || detail.clientId !== clientId) return 'missing';
      if (detail.unreadable || !detail.quote) {
        const unreadable = detail.unreadable;
        setClients(prev => prev.map(c => c.info.id !== clientId ? c : {
          ...c,
          quotes: c.quotes.filter(q => q.id !== quoteId),
          unreadableQuotes: unreadable ? [...(c.unreadableQuotes ?? []).filter(u => u.id !== quoteId), unreadable] : c.unreadableQuotes,
        }));
        return 'unreadable';
      }
      const document = detail.quote;
      const stored = await cacheQuoteDetail(userId, { ...detail, quote: document });
      if (!stored) {
        // The device got its own copy meanwhile (another tab): show that one.
        localReloadRef.current?.();
        return 'error';
      }
      const revision = quoteRevision(document);
      if (revision) baselines.current.set(quoteId, revision);
      readDocuments.current.set(quoteId, document);
      setClients(prev => prev.map(c => c.info.id !== clientId ? c : {
        ...c, quotes: c.quotes.map(q => q.id === quoteId && isQuoteShell(q) ? document : q),
      }));
      return 'ready';
    })().catch(error => {
      logger.warn('clientdata.quote_detail_failed', { error });
      return 'error' as const;
    }).finally(() => { detailLoads.current.delete(quoteId); });
    detailLoads.current.set(quoteId, load);
    return load;
  }, [isAuthenticated, userId]);

  /** The whole document of a list row, read first when the device only has its index; null (and a message) when it cannot be had. */
  const quoteDocument = useCallback(async (clientId: string, quoteId: string): Promise<Quote | null> => {
    const outcome = await loadQuoteDetail(clientId, quoteId);
    const read = readDocuments.current.get(quoteId);
    readDocuments.current.delete(quoteId);
    const listed = clientsRef.current.find(c => c.info.id === clientId)?.quotes.find(q => q.id === quoteId);
    const quote = listed && !isQuoteShell(listed) ? listed : read;
    if (outcome === 'ready' && quote) return quote;
    toast.error(outcome === 'offline' ? 'Questo preventivo non è salvato sul dispositivo: collegati a internet e riprova.'
      : outcome === 'missing' ? 'Questo preventivo non c’è più.' : 'Non riesco a leggere il preventivo. Riprova.', { id: 'quote-document', duration: 8000 });
    return null;
  }, [loadQuoteDetail]);

  /** «Rinomina preventivo» from a list: only the title changes, saved like any edit. */
  const handleRenameQuote = useCallback(async (clientId: string, quoteId: string, subject: string) => {
    const quote = await quoteDocument(clientId, quoteId);
    if (!quote) return false;
    return (quote.subject ?? '') === subject || handleUpdateQuote(clientId, { ...quote, subject });
  }, [quoteDocument, handleUpdateQuote]);

  // Delete quote: hidden at once, staged when the undo window ends.
  const handleDeleteQuote = useCallback(async (clientId: string, quoteId: string) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    let quote = clientsRef.current.find(c => c.info.id === clientId)?.quotes.find(q => q.id === quoteId);
    if (!quote) return;
    // #58a: a list row is deleted with its document (the trash keeps what is restored).
    if (isQuoteShell(quote)) {
      const outcome = await loadQuoteDetail(clientId, quoteId);
      if (outcome !== 'ready') {
        toast.error(outcome === 'offline'
          ? 'Questo preventivo non è salvato sul dispositivo: collegati a internet per eliminarlo.'
          : 'Non è stato possibile eliminare il preventivo. Riprova.', { id: 'shell-delete', duration: 8000 });
        return;
      }
      quote = clientsRef.current.find(c => c.info.id === clientId)?.quotes.find(q => q.id === quoteId) ?? quote;
    }
    const key = `quote:${quoteId}`;
    const scheduled = deferred.schedule(key, async () => {
      // Committed (window ended or page hidden): the Annulla toast would now do nothing.
      toast.dismiss(key);
      try {
        revision.current++;
        await offline.stageDeleteQuote(quoteId, userId);
        setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.filter(q => q.id !== quoteId) } : c));
        if (navigator.onLine) offline.scheduleSync(userId);
      } catch (error) {
        logger.warn('clientdata.delete_quote_failed', { error });
        toast.error('Eliminazione non riuscita: il preventivo è stato ripristinato.', { id: `${key}-failed`, duration: 8000 });
      } finally {
        setHiddenKey(key, false);
      }
    });
    if (!scheduled) return;
    revision.current++;
    setHiddenKey(key, true);
    showUndoToast(key, deletedQuoteNotice(quoteLabel(quote)), () => {
      if (deferred.undo(key)) { revision.current++; setHiddenKey(key, false); }
      else toast.error(UNDO_TOO_LATE, { id: `${key}-late`, duration: 6000 });
    }, UNDO_WINDOW_MS, 'Altre azioni per ' + (quote.subject?.trim() || 'Preventivo ' + quoteLabel(quote)));
  }, [deferred, isAuthenticated, loadQuoteDetail, setHiddenKey, userId]);

  return {
    clients: visibleClients,
    isDataLoading, dataError, retryData, storageUpdateRequired,
    handleCreateClient,
    handleUpdateClient,
    handleDeleteClient,
    handleCreateQuote,
    handleUpdateQuote,
    handleRenameQuote,
    quoteDocument,
    handleDeleteQuote,
    loadQuoteDetail,
  };
};
