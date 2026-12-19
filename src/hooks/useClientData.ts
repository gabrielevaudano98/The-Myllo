import { normalizeCustomerName, validCustomerName } from '../domain/customer';
import toast from 'react-hot-toast';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Client, ClientInfo, Quote, CompanySettings, QuoteType } from '../types';
import * as remoteDb from '../services/db';
import * as offline from '../services/offline';
import { useAuth } from './useAuth';
import { DEFAULT_SETTINGS, DEFAULT_SAVED_MODULES } from '../constants/defaults';

type ArchiveError = 'unavailable' | 'blocked' | 'version-changed';

function classifyArchiveError(error: unknown): ArchiveError {
  if (error instanceof Error && error.message === 'OFFLINE_DB_BLOCKED') return 'blocked';
  if (error instanceof Error && (error.name === 'VersionError' || error.message === 'OFFLINE_DB_VERSION_CHANGED')) return 'version-changed';
  return 'unavailable';
}

export const useClientData = (onSettingsLoaded: (s: CompanySettings) => void) => {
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
  const [clients, setClients] = useState<Client[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);

  useEffect(() => {
    const onVersionChange = () => setStorageUpdateRequired(true);
    window.addEventListener('myllo:offline-versionchange', onVersionChange);
    return () => window.removeEventListener('myllo:offline-versionchange', onVersionChange);
  }, []);

  useEffect(() => {
    let mounted = true;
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

    const fetchRemoteAndPersist = async () => {
      if (!isAuthenticated || !userId || !navigator.onLine) return null;
      try {
        await offline.processQueue(userId);
        if (!mounted || (await offline.pendingCount(userId))) return null;
        const version = revision.current;
        const remoteClients = await remoteDb.getClientsWithQuotes(userId);
        if (!mounted || (await offline.pendingCount(userId))) return null;
        if (version !== revision.current) return null;
        // Persist remote authoritative copy into local IndexedDB
        try {
          if (!await offline.replaceClientsAndQuotes(remoteClients, userId, () => mounted && version === revision.current)) return null;
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn('[useClientData] failed to persist remote clients locally', e);
        }
        // Also ensure company settings persisted
        try {
          const settingsRevision = offline.getSettingsRevision();
          let remoteSettings = await remoteDb.getCompanySettings(userId);
          if (!remoteSettings) {
            remoteSettings = { ...DEFAULT_SETTINGS, savedModules: [...DEFAULT_SAVED_MODULES] };
          }
          if (mounted && await offline.cacheSettingsIfQueueEmpty(remoteSettings, userId, settingsRevision) && mounted && settingsRevision === offline.getSettingsRevision()) onSettingsLoaded(remoteSettings);
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn('[useClientData] failed to persist remote settings locally', e);
        }
        return version === revision.current ? remoteClients : null;
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[useClientData] remote fetch failed', e);
        return null;
      }
    };

    const initialize = async () => {
      setIsDataLoading(true);
      await offline.setUserScope(isAuthenticated && userId ? userId : undefined);
      await offline.initDB(userId);

      if (!mounted) return;
      const snapshot = await fetchRemoteAndPersist();
      if (!mounted) return;
      if (snapshot) {
        setClients(snapshot);
      } else {
        const [cached, settings, pending] = await Promise.all([
          offline.getAllClientsWithQuotes(userId), offline.getSettings(userId), offline.pendingCount(userId)
        ]);
        if (!mounted) return;
        // Never present a failed first fetch as an empty customer archive.
        if (!cached.length && !settings && !pending) return fail();
        setClients(cached);
        if (settings) onSettingsLoaded(settings);
        if (navigator.onLine && !pending) toast('Archivio locale aperto. Sincronizzazione non disponibile.', { id: 'local-archive' });
      }
      clearTimeout(timeout);
      opening.current = false;
      setIsDataLoading(false);
    };

    // One listener owns replay and refresh. Coalesce reconnects during initialization.
    let pending = initialize();
    let refreshQueued = false;
    const handleOnlineRefresh = () => {
      if (!mounted || !isAuthenticated || !userId || !navigator.onLine || refreshQueued) return;
      refreshQueued = true;
      pending = pending.catch(() => undefined).then(async () => {
        if (!mounted || !navigator.onLine) return;
        const snapshot = await fetchRemoteAndPersist();
        if (mounted && snapshot) setClients(snapshot);
      }).catch(error => {
        console.warn('[useClientData] resume sync failed', error);
      }).finally(() => { refreshQueued = false; });
    };
    // Resuming an already-open editor must not replace its draft with a remote snapshot.
    // Replay durable operations only; full refresh stays with initialization/reconnection.
    let replayQueued = false;
    const handleResume = () => {
      if (!mounted || !isAuthenticated || !userId || !navigator.onLine || refreshQueued || replayQueued) return;
      replayQueued = true;
      pending = pending.catch(() => undefined).then(async () => {
        if (mounted && navigator.onLine) await offline.processQueue(userId);
      }).catch(() => undefined).finally(() => { replayQueued = false; });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleResume();
    };
    void pending.catch(fail);
    window.addEventListener('online', handleOnlineRefresh);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mounted = false;
      clearTimeout(timeout);
      window.removeEventListener('online', handleOnlineRefresh);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);

    };
  }, [isAuthenticated, userId, onSettingsLoaded, attempt]);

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

  // Keep the customer and its pending mutation durable before navigating.
  const handleCreateClient = useCallback(async (info: ClientInfo) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    if (!validCustomerName(info.name)) throw new Error('Nome cliente obbligatorio');
    info = { ...info, name: normalizeCustomerName(info.name) };
    revision.current++;
    const id = crypto.randomUUID();
    const client: ClientInfo = { ...info, id, createdAt: new Date().toISOString(), pdfLanguage: info.pdfLanguage || 'it' };
    await offline.stageClient(client, 'createClient', userId);
    setClients(prev => [{ info: client, quotes: [] }, ...prev]);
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

  // Delete client
  const handleDeleteClient = useCallback(async (clientId: string) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    revision.current++;
    await offline.stageDeleteClient(clientId, userId);
    setClients(prev => prev.filter(c => c.info.id !== clientId));
    if (navigator.onLine) offline.scheduleSync(userId);
  }, [isAuthenticated, userId]);

  // Create quote
  const handleCreateQuote = useCallback(async (clientId: string, type: QuoteType = QuoteType.INTERNI, subject?: string, language?: string) => {
    if (!isAuthenticated || !userId) throw new Error("OFFLINE_SCOPE_CHANGED");
    revision.current++;
    const quote: Quote = {
      id: crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 11),
      date: new Date().toLocaleDateString('it-IT'),
      type,
      rooms: [],
      discount: 0,
      totalCost: 0,
      subject: subject ? subject.trim().slice(0, 55) : undefined,
      customModules: [],
      pdfLanguage: language || (clients.find(c => c.info.id === clientId)?.info.pdfLanguage) || 'it'
    };

    if (type === QuoteType.ESTERNI || type === QuoteType.GENERICA) {
      quote.workItems = [];
      if (type === QuoteType.ESTERNI) quote.externalArea = 0;
    }

    await offline.stageNewQuote(clientId, quote, userId);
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
    try {
      await offline.stageQuote(clientId, updatedQuote, userId);
    } catch {
      toast.error('Salvataggio sul dispositivo non riuscito. Verifica lo spazio libero prima di uscire.', {id: 'save-failed'});
      return false;
    }
    setClients(prev => prev.map(c => c.info.id === clientId
      ? { ...c, quotes: c.quotes.map(q => q.id === updatedQuote.id ? { ...updatedQuote, quoteNumber: updatedQuote.quoteNumber ?? q.quoteNumber } : q) } : c));
    if (navigator.onLine) offline.scheduleSync(userId);
    return true;
  }, [isAuthenticated, userId]);

  // Delete quote
  const handleDeleteQuote = useCallback(async (clientId: string, quoteId: string) => {
    if (!isAuthenticated || !userId) throw new Error('OFFLINE_SCOPE_CHANGED');
    revision.current++;
    await offline.stageDeleteQuote(quoteId, userId);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.filter(q => q.id !== quoteId) } : c));
    if (navigator.onLine) offline.scheduleSync(userId);
  }, [isAuthenticated, userId]);

  return {
    clients,
    isDataLoading, dataError, retryData, storageUpdateRequired,
    handleCreateClient,
    handleUpdateClient,
    handleDeleteClient,
    handleCreateQuote,
    handleUpdateQuote,
    handleDeleteQuote,
  };
};
