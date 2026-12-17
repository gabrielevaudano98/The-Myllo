import { useState, useEffect, useCallback } from 'react';
import { Client, ClientInfo, Quote, CompanySettings, QuoteType } from '../types';
import * as remoteDb from '../services/db';
import * as offline from '../services/offline';
import { useAuth } from './useAuth';
import { DEFAULT_SETTINGS, DEFAULT_SAVED_MODULES } from '../constants/defaults';

export const useClientData = (onSettingsLoaded: (s: CompanySettings) => void) => {
  const { isAuthenticated, userId } = useAuth();

  const [clients, setClients] = useState<Client[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const fetchRemoteAndPersist = async () => {
      if (!isAuthenticated || !userId || !navigator.onLine) return null;
      try {
        const remoteClients = await remoteDb.getClientsWithQuotes(userId);
        if (!mounted) return null;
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
        return remoteClients;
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

      // 1) If online and authenticated: prefer remote -> fetch remote and persist locally -> set state from remote
      if (navigator.onLine && isAuthenticated && userId) {
        const remoteClients = await fetchRemoteAndPersist();
        if (remoteClients && mounted) {
          setClients(remoteClients);
        } else {
          // remote fetch failed: fallback to local clients
          try {
            const offlineClients = await offline.getAllClientsWithQuotes();
            if (offlineClients && mounted) {
              setClients(offlineClients);
            }
            // load settings from local if present
            try {
              const cachedSettings = await offline.getSettings();
              if (cachedSettings && mounted) onSettingsLoaded(cachedSettings);
            } catch {
              // ignore
            }
          } catch {
            // ignore
          }
        }
      } else {
        // offline or unauthenticated: load from local IndexedDB
        try {
          const offlineClients = await offline.getAllClientsWithQuotes();
          if (offlineClients && mounted && offlineClients.length > 0) {
            setClients(offlineClients);
          } else {
            // no local data: seed empty or default
            setClients([]);
          }
          // load cached settings and notify
          try {
            const cachedSettings = await offline.getSettings();
            if (cachedSettings && mounted) onSettingsLoaded(cachedSettings);
          } catch {
            // ignore
          }
        } catch {
          // ignore
        }
      }

      // start background queue processing and auto-sync
      offline.startAutoSync(() => userId || undefined);

      setIsDataLoading(false);
    };

    initialize();

    // When network becomes online, attempt to reconcile by fetching remote and replacing local
    const handleOnlineRefresh = async () => {
      if (!isAuthenticated || !userId) return;
      try {
        // First process queued operations (so local pending writes go upstream)
        await offline.processQueue(userId);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[useClientData] processQueue on online failed', e);
      }
      // Then fetch remote authoritative state and persist locally
      const remoteClients = await remoteDb.getClientsWithQuotes(userId).catch((e) => {
        // eslint-disable-next-line no-console
        console.warn('[useClientData] online fetch failed', e);
        return null;
      });
      if (remoteClients) {
        try {
          await offline.replaceClientsAndQuotes(remoteClients);
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn('[useClientData] failed to replace local db with remote', e);
        }
        if (mounted) setClients(remoteClients);
      }
      // refresh settings from remote as well
      try {
        const remoteSettings = await remoteDb.getCompanySettings(userId);
        if (remoteSettings) {
          if (mounted) await offline.saveSettings(remoteSettings);
          if (mounted) onSettingsLoaded(remoteSettings);
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[useClientData] failed to refresh settings on online', e);
      }
    };

    window.addEventListener('online', handleOnlineRefresh);

    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnlineRefresh);
      offline.stopAutoSync();
    };
  }, [isAuthenticated, userId, onSettingsLoaded]);

  // Create client
  const handleCreateClient = useCallback(async (info: ClientInfo) => {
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
  }, [isAuthenticated, userId]);

  // Update client
  const handleUpdateClient = useCallback(async (info: ClientInfo) => {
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
    await offline.deleteClient(clientId);
    setClients(prev => prev.filter(c => c.info.id !== clientId));

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        await remoteDb.deleteClient(clientId, userId);
      } catch {
        await offline.enqueueOperation({ type: 'deleteClient', payload: { clientId } });
      }
    } else {
      await offline.enqueueOperation({ type: 'deleteClient', payload: { clientId } });
    }
  }, [isAuthenticated, userId]);

  // Create quote
  const handleCreateQuote = useCallback(async (clientId: string, type: QuoteType = QuoteType.INTERNI, subject?: string, language?: string) => {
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
    await offline.saveQuote(clientId, updatedQuote);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.map(q => q.id === updatedQuote.id ? updatedQuote : q) } : c));

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        await remoteDb.updateQuote(updatedQuote, userId);
      } catch {
        await offline.enqueueOperation({ type: 'updateQuote', payload: { quote: updatedQuote } });
      }
    } else {
      await offline.enqueueOperation({ type: 'updateQuote', payload: { quote: updatedQuote } });
    }
  }, [isAuthenticated, userId]);

  // Delete quote
  const handleDeleteQuote = useCallback(async (clientId: string, quoteId: string) => {
    await offline.deleteQuote(quoteId);
    setClients(prev => prev.map(c => c.info.id === clientId ? { ...c, quotes: c.quotes.filter(q => q.id !== quoteId) } : c));

    if (navigator.onLine && isAuthenticated && userId) {
      try {
        await remoteDb.deleteQuote(quoteId, userId);
      } catch {
        await offline.enqueueOperation({ type: 'deleteQuote', payload: { quoteId } });
      }
    } else {
      await offline.enqueueOperation({ type: 'deleteQuote', payload: { quoteId } });
    }
  }, [isAuthenticated, userId]);

  return {
    clients,
    isDataLoading,
    handleCreateClient,
    handleUpdateClient,
    handleDeleteClient,
    handleCreateQuote,
    handleUpdateQuote,
    handleDeleteQuote,
  };
};