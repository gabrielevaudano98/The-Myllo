import { useSession } from './contexts/SessionContext';
import { matchKey, quoteKey, quoteLabel, priced } from './domain/quote';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType, CustomModule } from '../types';
import AppLayout from './components/AppLayout';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { useAuth } from './hooks/useAuth';
import { useClientData } from './hooks/useClientData';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { ClientDetails } from './pages/ClientDetails';
import { QuoteEditor } from './pages/QuoteEditor';
import { SettingsScreen } from './pages/SettingsScreen';
import { Loader2 } from 'lucide-react';
import { ClientForm } from '../components/ClientForm';
import { useMobileEnhancements } from './hooks/useMobileEnhancements';
import * as offline from './services/offline';
import * as remoteDb from './services/db';
import { ModulesSettings } from './pages/ModulesSettings';
import { DEFAULT_SETTINGS } from './constants/defaults';
import toast from 'react-hot-toast';

enum Screen {
  DASHBOARD = 'DASHBOARD',
  CREATE_CLIENT = 'CREATE_CLIENT',
  EDIT_CLIENT = 'EDIT_CLIENT',
  CLIENT_DETAILS = 'CLIENT_DETAILS',
  QUOTE_EDITOR = 'QUOTE_EDITOR',
  ADD_ROOM_MODAL = 'ADD_ROOM_MODAL',
  SETTINGS = 'SETTINGS',
  MODULES_SETTINGS = 'MODULES_SETTINGS'
}

type SortOption = 'newest' | 'oldest' | 'alphabetical' | 'alphabetical_reverse';

export const App: React.FC = () => {
  const { userId, isLoading, sessionError, refreshSession } = useSession();
  const reset = new URLSearchParams(location.search).get('auth') === 'reset';
  if (reset) return <Login />;
  if (isLoading) return <Waiting label="Verifica dell’accesso…" />;
  if (!userId && !sessionError) return <Login />;
  return <>
    {sessionError && <div role="alert" className="p-4 text-center bg-amber-50 text-amber-950">
      Non riesco a verificare la sessione. Controlla la connessione.{' '}
      <button className="underline" onClick={() => void refreshSession().catch(() => toast.error('Connessione non disponibile. Riprova.'))}>Riprova</button>
    </div>}
    {userId && <Workspace key={userId} />}
  </>;
};

function Waiting({ label }: { label: string }) {
  return <div role="status" className="min-h-screen flex flex-col gap-3 items-center justify-center">
    <Loader2 aria-hidden className="w-8 h-8 animate-spin text-brand-600" />{label}
  </div>;
}

const Workspace: React.FC = () => {
  useMobileEnhancements();

  const { isAuthenticated, isLoading: isAuthLoading, userId } = useAuth();

  const [companySettings, setCompanySettings] = useState<CompanySettings>(() => ({ ...DEFAULT_SETTINGS }));

  const handleSettingsLoaded = useCallback((loadedSettings: CompanySettings) => {
    setCompanySettings(prev => ({ ...prev, ...loadedSettings }));
  }, []);

  const {
    clients,
    isDataLoading, dataError, retryData,
    handleCreateClient: createClient,
    handleUpdateClient: updateClient,
    handleDeleteClient: deleteClient,
    handleCreateQuote: createQuote,
    handleUpdateQuote: updateQuote,
    handleDeleteQuote: deleteQuote
  } = useClientData(handleSettingsLoaded);

  const [screen, setScreen] = useState<Screen>(() => new URLSearchParams(location.search).get('auth') === 'link-google' ? Screen.SETTINGS : Screen.DASHBOARD);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);

  useEffect(() => {
    const handler = () => setScreen(Screen.SETTINGS);
    window.addEventListener('open-settings', handler as EventListener);
    return () => window.removeEventListener('open-settings', handler as EventListener);
  }, []);

  // Sync module changes (save/delete) to Supabase & local storage
  useEffect(() => {
    const saveHandler = (evt: Event) => {
      try {
        const ce = evt as CustomEvent;
        const mod = ce.detail as CustomModule | undefined;
        if (!mod) return;

        setCompanySettings(prev => {
          const existing = Array.isArray(prev.savedModules) ? [...prev.savedModules] : [];
          const idx = existing.findIndex(m => m.id === mod.id);
          let newModules;
          if (idx >= 0) {
            existing[idx] = { ...existing[idx], ...mod };
            newModules = existing;
          } else {
            newModules = [mod, ...existing];
          }
          const updatedSettings: CompanySettings = { ...prev, savedModules: newModules };
          
          offline.saveSettings(updatedSettings, userId).catch(() => {});
          if (isAuthenticated && userId && navigator.onLine) {
            remoteDb.upsertCompanySettings(userId, updatedSettings)
              .then(() => toast.success('Modulo salvato online'))
              .catch(() => {
                offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: updatedSettings } }, userId);
                toast.success('Modulo salvato localmente');
              });
          } else {
            offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: updatedSettings } }, userId);
            toast.success('Modulo salvato (in coda per sync)');
          }
          return updatedSettings;
        });
      } catch (e) { console.error(e); }
    };

    const deleteHandler = (evt: Event) => {
      try {
        const ce = evt as CustomEvent;
        const payload = ce.detail as { id: string } | undefined;
        if (!payload) return;

        setCompanySettings(prev => {
          const updatedModules = (prev.savedModules || []).filter(m => m.id !== payload.id);
          const updatedSettings = { ...prev, savedModules: updatedModules };
          
          offline.saveSettings(updatedSettings, userId).catch(() => {});
          if (isAuthenticated && userId && navigator.onLine) {
            remoteDb.upsertCompanySettings(userId, updatedSettings).catch(() =>
              offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: updatedSettings } }, userId));
          } else {
            offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: updatedSettings } }, userId);
          }
          return updatedSettings;
        });
      } catch (e) { console.error(e); }
    };

    window.addEventListener('save-module-to-settings', saveHandler as EventListener);
    window.addEventListener('delete-module-from-settings', deleteHandler as EventListener);
    return () => {
      window.removeEventListener('save-module-to-settings', saveHandler as EventListener);
      window.removeEventListener('delete-module-from-settings', deleteHandler as EventListener);
    };
  }, [isAuthenticated, userId]);

  const [documents, setDocuments] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('newest');

  const [modalConfig, setModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    isDanger?: boolean;
    confirmLabel?: string;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => { localStorage.removeItem('artimillo_settings_minimal'); }, []);

  useEffect(() => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    localStorage.setItem('theme', theme);
  }, [theme]);

  const selectedClient = clients.find(c => c.info.id === selectedClientId) || null;
  const selectedQuote = selectedClient?.quotes.find(q => q.id === selectedQuoteId) || null;

  const filteredClients = useMemo(() => {
    const term = matchKey(searchTerm);
    const result = clients.filter(({ info, quotes }) =>
      matchKey([info.name, info.city, info.phone, info.email].join(' ')).includes(term) ||
      quotes.some(q => quoteKey(q).includes(term)));
    return result.sort((a, b) => {
      const dateA = new Date(a.info.createdAt || 0).getTime();
      const dateB = new Date(b.info.createdAt || 0).getTime();
      switch (sortOption) {
        case 'newest': return dateB - dateA;
        case 'oldest': return dateA - dateB;
        case 'alphabetical': return a.info.name.localeCompare(b.info.name);
        case 'alphabetical_reverse': return b.info.name.localeCompare(a.info.name);
        default: return 0;
      }
    });
  }, [clients, searchTerm, sortOption]);

  const closeModal = () => setModalConfig(p => ({ ...p, isOpen: false }));
  const showConfirm = (title: string, message: string, onConfirm: () => void, isDanger = false, confirmLabel = 'Conferma') => {
    setModalConfig({ isOpen: true, title, message, onConfirm: () => { onConfirm(); closeModal(); }, isDanger, confirmLabel });
  };

  const handleCreateClient = async (info: ClientInfo) => {
    const client = await createClient(info);
    setSearchTerm('');
    setDocuments(false);
    openClientDetails(client.id);
  };

  const handleUpdateClient = async (info: ClientInfo) => {
    await updateClient(info);
    setScreen(Screen.CLIENT_DETAILS);
  };

  const requestDeleteClient = (clientId: string) => {
    const clientToDelete = clients.find(c => c.info.id === clientId);
    if (!clientToDelete) return;
    showConfirm('Elimina Cliente', `Eliminare "${clientToDelete.info.name}" e tutti i suoi preventivi (${clientToDelete.quotes.length})?`, async () => {
      await deleteClient(clientId);
      if (selectedClientId === clientId) {
        setSelectedClientId(null);
        setScreen(Screen.DASHBOARD);
      }
    }, true, 'Elimina');
  };

  const handleCreateQuote = async (type: QuoteType, subject?: string) => {
    if (!selectedClientId) return;
    const newQuote = await createQuote(selectedClientId, type, subject);
    setSelectedQuoteId(newQuote.id);
    setScreen(Screen.QUOTE_EDITOR);
  };

  const requestDeleteQuote = (quoteId: string) => {
    if (!selectedClient) return;
    const quoteToDelete = selectedClient.quotes.find(q => q.id === quoteId);
    if (!quoteToDelete) return;
    showConfirm('Elimina Preventivo', `Sei sicuro di voler eliminare il preventivo ${quoteLabel(quoteToDelete)}?`, async () => {
      await deleteQuote(selectedClient.info.id, quoteId);
    }, true, 'Elimina');
  };

  const handleUpdateQuote = useCallback(async (updated: Quote) => {
    if (!selectedClient) return false;
    return updateQuote(selectedClient.info.id, updated);
  }, [selectedClient, updateQuote]);

  const handleSaveRoom = useCallback(async (room: CalculatedRoom) => {
    if (!selectedQuote || !selectedClient) return false;
    const existingIndex = selectedQuote.rooms.findIndex(r => r.id === room.id);
    const newRooms = existingIndex >= 0 ? selectedQuote.rooms.map(r => r.id === room.id ? room : r) : [...selectedQuote.rooms, room];
    const updatedQuote = priced({ ...selectedQuote, rooms: newRooms });
    const saved = await updateQuote(selectedClient.info.id, updatedQuote);
    if (!saved) return false;
    setEditingRoomId(null);
    setScreen(Screen.QUOTE_EDITOR);
    return true;
  }, [selectedQuote, selectedClient, updateQuote]);

  const requestRemoveRoom = (roomId: string) => {
    if (!selectedQuote || !selectedClient) return;
    const room = selectedQuote.rooms.find(r => r.id === roomId);
    if (!room) return;
    showConfirm('Elimina Stanza', `Vuoi eliminare "${room.name}" dal preventivo?`, async () => {
      const newRooms = selectedQuote.rooms.filter(r => r.id !== roomId);
      const updatedQuote = priced({ ...selectedQuote, rooms: newRooms });
      updateQuote(selectedClient.info.id, updatedQuote);
    }, true, 'Elimina');
  };

  const handleEditRoom = (room: CalculatedRoom) => { setEditingRoomId(room.id); setScreen(Screen.ADD_ROOM_MODAL); };
  const handleCancelRoom = () => { setEditingRoomId(null); setScreen(Screen.QUOTE_EDITOR); };

  const handleOpenQuote = (quoteId: string, clientId: string) => {
    setSelectedClientId(clientId);
    setSelectedQuoteId(quoteId);
    setScreen(Screen.QUOTE_EDITOR);
  };

  const openClientDetails = (clientId: string) => {
    setSelectedClientId(clientId);
    setScreen(Screen.CLIENT_DETAILS);
  };

  const handleSaveSettings = async (s: CompanySettings) => {
    setCompanySettings(s);
    offline.saveSettings(s, userId).catch(() => {});
    if (isAuthenticated && userId && navigator.onLine) {
      remoteDb.upsertCompanySettings(userId, s).catch((e) => {
        console.warn('[App] failed to save settings remotely', e);
        offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: s } }, userId);
      });
    } else {
      offline.enqueueOperation({ type: 'upsertCompanySettings', payload: { settings: s } }, userId);
    }
  };

  const openModulesSettings = () => setScreen(Screen.MODULES_SETTINGS);

  if (dataError) return <div role="alert" className="min-h-screen flex flex-col gap-4 items-center justify-center p-6 text-center">
    <h1 className="text-2xl">Accesso effettuato</h1>
    <p>Non è stato possibile aprire l’archivio. Controlla la connessione e lo spazio disponibile.</p>
    <button className="action" onClick={retryData}>Riprova</button>
  </div>;
  if (isAuthLoading || isDataLoading) return <Waiting label="Apertura dell’archivio…" />;

  return (
    <AppLayout onOpenSettings={() => setScreen(Screen.SETTINGS)}>
      <main className="max-w-full md:max-w-7xl mx-0 md:mx-auto px-2 md:px-4 py-2 h-full safe-main">
        {screen === Screen.DASHBOARD && (
          <Dashboard documents={documents} setDocuments={setDocuments}
            onOpenQuote={handleOpenQuote}
            filteredClients={filteredClients}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            sortOption={sortOption}
            setSortOption={setSortOption}
            onCreateClient={() => setScreen(Screen.CREATE_CLIENT)}
            onOpenClient={openClientDetails}
            onDeleteClient={requestDeleteClient}
          />
        )}

        {(screen === Screen.CREATE_CLIENT || screen === Screen.EDIT_CLIENT) && (
          <div className="max-w-4xl mx-auto">
            <ClientForm
              initialData={screen === Screen.EDIT_CLIENT && selectedClient ? selectedClient.info : undefined}
              onSave={screen === Screen.EDIT_CLIENT ? handleUpdateClient : handleCreateClient}
              onCancel={() => setScreen(screen === Screen.EDIT_CLIENT && selectedClient ? Screen.CLIENT_DETAILS : Screen.DASHBOARD)}
            />
          </div>
        )}

        {screen === Screen.CLIENT_DETAILS && selectedClient && (
          <ClientDetails
            client={selectedClient}
            onBack={() => setScreen(Screen.DASHBOARD)}
            onEditClient={() => setScreen(Screen.EDIT_CLIENT)}
            onCreateQuote={(type, subject) => handleCreateQuote(type, subject)}
            onOpenQuote={(quoteId) => handleOpenQuote(quoteId, selectedClient.info.id)}
            onDeleteQuote={requestDeleteQuote}
          />
        )}

        {(screen === Screen.QUOTE_EDITOR || screen === Screen.ADD_ROOM_MODAL) && selectedQuote && selectedClient && (
          <QuoteEditor key={selectedQuote.id}
            selectedQuote={selectedQuote}
            selectedClientInfo={selectedClient.info}
            companySettings={companySettings}
            editingRoomId={editingRoomId}
            isRoomFormActive={screen === Screen.ADD_ROOM_MODAL}
            onAddRoom={() => { setEditingRoomId(null); setScreen(Screen.ADD_ROOM_MODAL); }}
            onEditRoom={handleEditRoom}
            onRemoveRoom={requestRemoveRoom}
            onSaveRoom={handleSaveRoom}
            onCancelRoom={handleCancelRoom}
            onBack={() => setScreen(Screen.CLIENT_DETAILS)}
            onUpdateQuote={handleUpdateQuote}
          />
        )}

        {screen === Screen.SETTINGS && (
          <SettingsScreen
            theme={theme}
            setTheme={setTheme}
            onBack={() => setScreen(Screen.DASHBOARD)}
            settings={companySettings}
            onSaveSettings={handleSaveSettings}
            onOpenModules={openModulesSettings}
          />
        )}

        {screen === Screen.MODULES_SETTINGS && (
          <ModulesSettings
            settings={companySettings}
            onSaveSettings={handleSaveSettings}
            onBack={() => setScreen(Screen.SETTINGS)}
          />
        )}
      </main>

      <ConfirmationModal
        isOpen={modalConfig.isOpen}
        title={modalConfig.title}
        message={modalConfig.message}
        confirmLabel={modalConfig.confirmLabel}
        isDanger={modalConfig.isDanger}
        onConfirm={modalConfig.onConfirm}
        onCancel={closeModal}
      />
    </AppLayout>
  );
};