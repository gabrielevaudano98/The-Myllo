import toast from 'react-hot-toast';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Client, ClientInfo, Quote, CompanySettings, QuoteType } from '../types';
import * as remoteDb from '../services/db';
import * as offline from '../services/offline';
import { useAuth } from './useAuth';
import { DEFAULT_SETTINGS, DEFAULT_SAVED_MODULES } from '../constants/defaults';

export const useClientData = (onSettingsLoaded: (s: CompanySettings) => void) => {
  const { isAuthenticated, userId } = useAuth();

  const [dataError, setDataError] = useState(false);
  const [attempt, retry] = useState(0);
  const retryData = () => {
    setDataError(false);
    setIsDataLoading(true);
    retry(value => value + 1);
  };
  const revision = useRef(0);
  const [clients, setClients] = useState<Client[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const fail = () => {
      if (!mounted) return;
      mounted = false;
      setDataError(true);
      setIsDataLoading(false);
    };
    const timeout = setTimeout(fail, 22000);

    const fetchRemoteAndPersist = async () => {
      if (!isAuthenticated || !userId || !navigator.onLine) return null;
      try {
        await offline.processQueue(userId);
        if (!mounted || (await offline.pendingCount())) return null;
        const version = revision.current;
        const remoteClients = await remoteDb.getClientsWithQuotes(userId);
        if (!mounted || (await offline.pendingCount())) return null;
        if (version !== revision.current) return null;
        // Persist remote authoritative copy into local IndexedDB
        try {
          await offline.replaceClientsAndQuotes(remoteClients);
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn('[useClientData] failed to persist remote clients locally', e);
        }
        // Also ensure company settings persisted
        try {
          let remoteSettings = await remoteDb.getCompanySettings(userId);
          if (!remoteSettings) {
            remoteSettings = { ...DEFAULT_SETTINGS, savedModules: [...DEFAULT_SAVED_MODULES] };
            try {
              await remoteDb.upsertCompanySettings(userId, remoteSettings);
            } catch {
              // ignore
            }
          }
          if (mounted) await offline.saveSettings(remoteSettings);
          if (mounted) onSettingsLoaded(remoteSettings);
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
      await offline.initDB();

      if (!mounted) return;
      const snapshot = await fetchRemoteAndPersist();
      if (!mounted) return;
      if (snapshot) {
        setClients(snapshot);
      } else {
        const [cached, settings, pending] = await Promise.all([
          offline.getAllClientsWithQuotes(), offline.getSettings(), offline.pendingCount()
        ]);
        if (!mounted) return;
        // Never present a failed first fetch as an empty customer archive.
        if (!cached.length && !settings && !pending) return fail();
        setClients(cached);
        if (settings) onSettingsLoaded(settings);
        if (navigator.onLine && !pending) toast('Archivio locale aperto. Sincronizzazione non disponibile.', { id: 'local-archive' });
      }
      clearTimeout(timeout);
      setIsDataLoading(false);
    };

    // One listener owns replay and refresh. Coalesce reconnects during initialization.
    let pending = initialize();
    const handleOnlineRefresh = () => {
      pending = pending.catch(() => undefined).then(async () => {
        if (!mounted || !navigator.onLine) return;
        const snapshot = await fetchRemoteAndPersist();
        if (mounted && snapshot) setClients(snapshot);
      });
    };
    void pending.catch(fail);
    window.addEventListener('online', handleOnlineRefresh);

    return () => {
      mounted = false;
      clearTimeout(timeout);
      window.removeEventListener('online', handleOnlineRefresh);

    };
  }, [isAuthenticated, userId, onSettingsLoaded, attempt]);

  // Create client
  const handleCreateClient = useCallback(async (info: ClientInfo) => {
    revision.current++;
    const id = crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 11);
    const createdAt = new Date().toISOString();
    const client: ClientInfo = { ...info, id, createdAt, pdfLanguage: info.pdfLanguage || 'it' };

    // Save offline first
    await offline.saveClient({
      id: client.id,
      name: client.name,
      address: client.address,
      city: client.city,
      zip: client.zip,
      province: client.province,
      tax_id: client.taxId,
      email: client.email,
      phone: client.phone,
      createdAt: client.createdAt,
      pdf_language: client.pdfLanguage || 'it'
    });

    setClients(prev => [{ info: client, quotes: [] }, ...prev]);

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        await remoteDb.createClient(client, userId);
      } catch {
        await offline.enqueueOperation({ type: 'createClient', payload: { client } });
      }
    } else {
      await offline.enqueueOperation({ type: 'createClient', payload: { client } });
    }
    return client;
  }, [isAuthenticated, userId]);

  // Update client
  const handleUpdateClient = useCallback(async (info: ClientInfo) => {
    revision.current++;
    const payload = {
      id: info.id, name: info.name, address: info.address, city: info.city, zip: info.zip,
      province: info.province, tax_id: info.taxId, email: info.email, phone: info.phone,
      createdAt: info.createdAt, pdf_language: info.pdfLanguage || 'it'
    };

    await offline.saveClient(payload);
    setClients(prev => prev.map(c => c.info.id === info.id ? { ...c, info } : c));

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        await remoteDb.updateClient(info, userId);
      } catch {
        await offline.enqueueOperation({ type: 'updateClient', payload: { client: info } });
      }
    } else {
      await offline.enqueueOperation({ type: 'updateClient', payload: { client: info } });
    }
  }, [isAuthenticated, userId]);

  // Delete client
  const handleDeleteClient = useCallback(async (clientId: string) => {
    revision.current++;
    await offline.deleteClient(clientId);
    setClients(prev => prev.filter(c => c.info.id !== clientId));

    await offline.enqueueOperation({ type: 'deleteClient', payload: { clientId } });
    if (navigator.onLine && userId) await offline.processQueue(userId);
  }, [isAuthenticated, userId]);

  // Create quote
  const handleCreateQuote = useCallback(async (clientId: string, type: QuoteType = QuoteType.INTERNI, subject?: string, language?: string) => {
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

    await offline.saveQuote(clientId, quote);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: [quote, ...c.quotes] } : c));

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        const resp = await remoteDb.createQuote(clientId, quote, userId);
        const returnedNumber = (resp as any)?.quote_number || (resp as any)?.quoteNumber;
        if (returnedNumber) {
          const updatedQuote = { ...quote, quoteNumber: returnedNumber };
          await offline.saveQuote(clientId, updatedQuote);
          setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.map(q => q.id === updatedQuote.id ? updatedQuote : q) } : c));
        }
      } catch {
        await offline.enqueueOperation({ type: 'createQuote', payload: { clientId, quote } });
      }
    } else {
      await offline.enqueueOperation({ type: 'createQuote', payload: { clientId, quote } });
    }

    return quote;
  }, [clients, isAuthenticated, userId]);

  // Update quote
  const handleUpdateQuote = useCallback(async (clientId: string, updatedQuote: Quote) => {
    revision.current++;
    if (!isAuthenticated || !userId) return;
    try {
      await offline.stageQuote(clientId, updatedQuote);
    } catch {
      toast.error('Salvataggio sul dispositivo non riuscito. Verifica lo spazio libero prima di uscire.', {id: 'save-failed'});
      return;
    }
    setClients(prev => prev.map(c => c.info.id === clientId
      ? { ...c, quotes: c.quotes.map(q => q.id === updatedQuote.id ? updatedQuote : q) } : c));
    if (navigator.onLine) offline.scheduleSync(userId);
  }, [isAuthenticated, userId]);

  // Delete quote
  const handleDeleteQuote = useCallback(async (clientId: string, quoteId: string) => {
    revision.current++;
    await offline.deleteQuote(quoteId);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.filter(q => q.id !== quoteId) } : c));

    await offline.enqueueOperation({ type: 'deleteQuote', payload: { quoteId } });
    if (navigator.onLine && userId) await offline.processQueue(userId);
  }, [isAuthenticated, userId]);

  return {
    clients,
    isDataLoading, dataError, retryData,
    handleCreateClient,
    handleUpdateClient,
    handleDeleteClient,
    handleCreateQuote,
    handleUpdateQuote,
    handleDeleteQuote,
  };
};