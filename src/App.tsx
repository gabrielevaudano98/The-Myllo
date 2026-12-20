import { customerMatches } from './domain/customer';
import { useSession } from './contexts/SessionContext';
import { deleteQuoteConfirmation } from './domain/deleteConfirmation';
import { matchKey, quoteKey } from './domain/quote';
import { persistSort, readSort, sortClients, type SortOption } from './domain/clientSort';
import { inlineClientInfo } from './domain/quoteArchive';
import type { NewQuoteTarget } from './components/NewQuoteDialog';
import { commitLocal, saveFailed, type SaveOutcome } from './domain/saveOutcome';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType } from '../types';
import AppLayout from './components/AppLayout';
import type { WorkspaceSection } from './components/Header';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { useAuth } from './hooks/useAuth';
import { useClientData } from './hooks/useClientData';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { ClientDetails } from './pages/ClientDetails';
import { Loader2 } from 'lucide-react';
import { ClientForm } from '../components/ClientForm';
import { pickFocusTarget } from './domain/focusReturn';
import { useMobileEnhancements } from './hooks/useMobileEnhancements';
import * as offline from './services/offline';
import { createSaveGuard, executeSettingsCommand, saveFeedback, type SettingsCommand, type SaveOutcome as SettingsSaveOutcome } from './domain/settingsSave';
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary';
import { importWithRetry } from './services/chunkRecovery';
import { DEFAULT_SETTINGS } from './constants/defaults';
import toast from 'react-hot-toast';
import { readTheme, persistTheme, applyTheme } from './utils/theme';

const QuoteEditor = React.lazy(() => importWithRetry(() => import('./pages/QuoteEditor')).then(m => ({ default: m.QuoteEditor })));
const SettingsScreen = React.lazy(() => importWithRetry(() => import('./pages/SettingsScreen')).then(m => ({ default: m.SettingsScreen })));
const ModulesSettings = React.lazy(() => importWithRetry(() => import('./pages/ModulesSettings')).then(m => ({ default: m.ModulesSettings })));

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

  const [screen, setScreen] = useState<Screen>(() => new URLSearchParams(location.search).get('auth') === 'link-google' ? Screen.SETTINGS : Screen.DASHBOARD);

  const {
    clients,
    isDataLoading, dataError, retryData, storageUpdateRequired,
    handleCreateClient: createClient,
    handleUpdateClient: updateClient,
    handleDeleteClient: deleteClient,
    handleCreateQuote: createQuote,
    handleUpdateQuote: updateQuote,
    handleDeleteQuote: deleteQuote
  } = useClientData(handleSettingsLoaded, screen === Screen.DASHBOARD);

  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [settingsReturn, setSettingsReturn] = useState<Screen | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  // Where the editor's back button returns: the archive it was opened from, or the client sheet.
  const [editorReturn, setEditorReturn] = useState<Screen.DASHBOARD | Screen.CLIENT_DETAILS>(Screen.CLIENT_DETAILS);

  const [documents, setDocuments] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>(() => readSort(userId));
  const changeSort = useCallback((v: SortOption) => { setSortOption(v); persistSort(userId, v); }, [userId]);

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

  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme);
  useEffect(() => {
    applyTheme(theme);
    persistTheme(theme);
  }, [theme]);

  const selectedClient = clients.find(c => c.info.id === selectedClientId) || null;
  const selectedQuote = selectedClient?.quotes.find(q => q.id === selectedQuoteId) || null;

  // Full archive (not the search-filtered list) so duplicate hints see every client.
  const clientInfos = useMemo(() => clients.map(c => c.info), [clients]);

  // Control that opened the client form, kept to restore focus when the form closes.
  const formOpener = useRef<{ element: HTMLElement | null; id: string } | null>(null);
  const openClientForm = (target: Screen.CREATE_CLIENT | Screen.EDIT_CLIENT, openerId: string) => {
    const active = document.activeElement;
    formOpener.current = { element: active instanceof HTMLElement && active !== document.body ? active : null, id: openerId };
    setScreen(target);
  };
  useEffect(() => {
    if (screen === Screen.CREATE_CLIENT || screen === Screen.EDIT_CLIENT) return;
    const opener = formOpener.current;
    if (!opener) return;
    formOpener.current = null;
    const target = pickFocusTarget(
      opener.element,
      () => document.getElementById(opener.id),
      () => {
        const heading = document.querySelector<HTMLElement>('#workspace-main h1');
        if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
        return heading;
      },
    );
    target?.focus();
  }, [screen]);

  const filteredClients = useMemo(() => {
    const term = matchKey(searchTerm);
    const result = clients.filter(({ info, quotes }) =>
      customerMatches(info, searchTerm) ||
      quotes.some(q => quoteKey(q).includes(term)));
    return sortClients(result, sortOption);
  }, [clients, searchTerm, sortOption]);

  const modalTrigger = useRef<HTMLElement | null>(null);
  const closeModal = () => setModalConfig(p => ({ ...p, isOpen: false }));
  const cancelModal = () => {
    closeModal();
    const trigger = modalTrigger.current;
    modalTrigger.current = null;
    if (trigger?.isConnected) setTimeout(() => trigger.focus(), 0);
  };
  const showConfirm = (title: string, message: string, onConfirm: () => void, isDanger = false, confirmLabel = 'Conferma') => {
    modalTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setModalConfig({ isOpen: true, title, message, onConfirm: () => { closeModal(); void Promise.resolve().then(onConfirm).catch(() => toast.error('Operazione non riuscita. Riprova.')); }, isDanger, confirmLabel });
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
    const count = clientToDelete.quotes.length;
    showConfirm(`Eliminare “${clientToDelete.info.name}”?`, count
      ? `Verranno eliminati anche ${count === 1 ? 'il suo preventivo' : `i suoi ${count} preventivi`}. Non si può annullare.`
      : 'Il cliente verrà rimosso dall’archivio. Non si può annullare.', async () => {
      await deleteClient(clientId);
      if (selectedClientId === clientId) {
        setSelectedClientId(null);
        setScreen(Screen.DASHBOARD);
      }
    }, true, 'Elimina cliente');
  };

  const handleCreateQuote = async (type: QuoteType, subject?: string) => {
    if (!selectedClientId) return;
    const newQuote = await createQuote(selectedClientId, type, subject);
    setSelectedQuoteId(newQuote.id);
    setEditorReturn(Screen.CLIENT_DETAILS);
    setScreen(Screen.QUOTE_EDITOR);
  };

  // Direct creation from the archives (#39): existing client, or a new one with just the name.
  const handleCreateQuoteFor = async (target: NewQuoteTarget, type: QuoteType, subject?: string) => {
    const clientId = target.kind === 'existing' ? target.clientId : (await createClient(inlineClientInfo(target.id, target.name))).id;
    const newQuote = await createQuote(clientId, type, subject);
    setSelectedClientId(clientId);
    setSelectedQuoteId(newQuote.id);
    setEditorReturn(Screen.DASHBOARD);
    setScreen(Screen.QUOTE_EDITOR);
  };

  const requestDeleteQuoteOf = (clientId: string, quoteId: string) => {
    const owner = clients.find(c => c.info.id === clientId);
    const quoteToDelete = owner?.quotes.find(q => q.id === quoteId);
    if (!owner || !quoteToDelete) return;
    const c = deleteQuoteConfirmation(quoteToDelete, owner.info.name);
    showConfirm(c.title, c.message, async () => {
      await deleteQuote(owner.info.id, quoteId);
    }, true, c.confirmLabel);
  };
  const requestDeleteQuote = (quoteId: string) => { if (selectedClient) requestDeleteQuoteOf(selectedClient.info.id, quoteId); };

  const handleUpdateQuote = useCallback(async (updated: Quote) => {
    if (!selectedClient) return false;
    return updateQuote(selectedClient.info.id, updated);
  }, [selectedClient, updateQuote]);

  // Receives the editor's full quote with the room merged in; closes the form only after
  // the local (IndexedDB) commit. Offline, the outcome says the sync is still pending.
  const handleSaveRoom = useCallback(async (quote: Quote): Promise<SaveOutcome> => {
    if (!selectedClient) return saveFailed('Cliente non disponibile. Riapri il preventivo e riprova.');
    const outcome = await commitLocal(() => updateQuote(selectedClient.info.id, quote), navigator.onLine);
    if (!outcome.ok) return outcome;
    setEditingRoomId(null);
    setScreen(Screen.QUOTE_EDITOR);
    return outcome;
  }, [selectedClient, updateQuote]);

  const handleEditRoom = (room: CalculatedRoom) => { setEditingRoomId(room.id); setScreen(Screen.ADD_ROOM_MODAL); };
  const handleCancelRoom = () => { setEditingRoomId(null); setScreen(Screen.QUOTE_EDITOR); };

  const handleOpenQuote = (quoteId: string, clientId: string, from: Screen.DASHBOARD | Screen.CLIENT_DETAILS = Screen.DASHBOARD) => {
    setSelectedClientId(clientId);
    setSelectedQuoteId(quoteId);
    setEditorReturn(from);
    setScreen(Screen.QUOTE_EDITOR);
  };

  const openClientDetails = (clientId: string) => {
    setSelectedClientId(clientId);
    setScreen(Screen.CLIENT_DETAILS);
  };

  const settingsRef = useRef(companySettings);
  useEffect(() => { settingsRef.current = companySettings; }, [companySettings]);
  const saveGuard = useRef(createSaveGuard()).current;
  const handleSaveSettings = useCallback((command: SettingsCommand): Promise<SettingsSaveOutcome> => saveGuard(async () => {
    const outcome = await executeSettingsCommand(
      { userId: isAuthenticated ? userId : null, online: navigator.onLine, stage: offline.stageSettings, scheduleSync: offline.scheduleSync },
      settingsRef.current, command);
    // Side effects run after the awaited write, never inside a state setter.
    if (outcome.kind === 'saved') { settingsRef.current = outcome.settings; setCompanySettings(outcome.settings); }
    const feedback = saveFeedback(outcome);
    if (feedback.tone === 'success') toast.success(feedback.message); else toast.error(feedback.message);
    return outcome;
  }), [saveGuard, isAuthenticated, userId]);

  const openModulesSettings = () => setScreen(Screen.MODULES_SETTINGS);

  if (dataError) return <div role="alert" className="min-h-screen flex flex-col gap-4 items-center justify-center p-6 text-center">
    <h1 className="text-2xl">Accesso effettuato</h1>
    <p>{dataError === 'blocked'
      ? 'L’aggiornamento dell’archivio è bloccato. Chiudi le altre schede di Myllo e poi premi Riprova.'
      : dataError === 'version-changed'
        ? 'L’archivio locale richiede una versione più recente di Myllo. Ricarica la pagina per continuare.'
        : 'Non è stato possibile aprire l’archivio. Controlla la connessione e lo spazio disponibile.'}</p>
    {dataError === 'version-changed'
      ? <button className="action" onClick={() => window.location.reload()}>Ricarica Myllo</button>
      : <button className="action" onClick={retryData}>Riprova</button>}
  </div>;
  if (isAuthLoading || isDataLoading) return <Waiting label="Apertura dell’archivio…" />;

  const section: WorkspaceSection = screen === Screen.SETTINGS || screen === Screen.MODULES_SETTINGS
    ? 'settings' : screen === Screen.QUOTE_EDITOR || screen === Screen.ADD_ROOM_MODAL || (screen === Screen.DASHBOARD && documents)
      ? 'quotes' : 'clients';
  const navigate = (next: WorkspaceSection) => {
    if (next === 'settings') setScreen(Screen.SETTINGS);
    else {
      setDocuments(next === 'quotes');
      setScreen(Screen.DASHBOARD);
    }
  };
  return (
    <AppLayout section={section} onNavigate={screen === Screen.DASHBOARD || screen === Screen.CLIENT_DETAILS ? navigate : undefined}>
      <main id="workspace-main" tabIndex={-1} className="workspace-main safe-main">
        <ChunkErrorBoundary key={screen === Screen.ADD_ROOM_MODAL ? Screen.QUOTE_EDITOR : screen}>
        <React.Suspense fallback={<Waiting label="Caricamento…" />}>
        {storageUpdateRequired && <div className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p role="alert">Un’altra scheda sta aggiornando l’archivio locale. I nuovi salvataggi non sono disponibili fino alla ricarica. Verifica prima le modifiche non salvate.</p>
          <button type="button" className="mt-2 underline font-semibold" onClick={() => {
            if (window.confirm('Le modifiche non salvate andranno perse. Vuoi ricaricare Myllo?')) window.location.reload();
          }}>Ricarica Myllo</button>
        </div>}
        {screen === Screen.DASHBOARD && (
          <Dashboard documents={documents} setDocuments={setDocuments}
            onOpenQuote={handleOpenQuote}
            filteredClients={filteredClients}
            clients={clients}
            preferenceScope={userId}
            onCreateQuote={handleCreateQuoteFor}
            onDeleteQuote={requestDeleteQuoteOf}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            sortOption={sortOption}
            setSortOption={changeSort}
            onCreateClient={() => openClientForm(Screen.CREATE_CLIENT, 'new-client-action')}
            onOpenClient={openClientDetails}
            onDeleteClient={requestDeleteClient}
          />
        )}

        {(screen === Screen.CREATE_CLIENT || screen === Screen.EDIT_CLIENT) && (
          <div className="max-w-4xl mx-auto">
            <ClientForm
              initialData={screen === Screen.EDIT_CLIENT && selectedClient ? selectedClient.info : undefined}
              existingClients={clientInfos}
              onSave={screen === Screen.EDIT_CLIENT ? handleUpdateClient : handleCreateClient}
              onCancel={() => setScreen(screen === Screen.EDIT_CLIENT && selectedClient ? Screen.CLIENT_DETAILS : Screen.DASHBOARD)}
            />
          </div>
        )}

        {screen === Screen.CLIENT_DETAILS && selectedClient && (
          <ClientDetails
            client={selectedClient}
            onBack={() => setScreen(Screen.DASHBOARD)}
            backLabel={documents ? 'Preventivi' : 'Clienti'}
            onEditClient={() => openClientForm(Screen.EDIT_CLIENT, 'edit-client-action')}
            onCreateQuote={(type, subject) => handleCreateQuote(type, subject)}
            onOpenQuote={(quoteId) => handleOpenQuote(quoteId, selectedClient.info.id, Screen.CLIENT_DETAILS)}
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
            onSaveRoom={handleSaveRoom}
            onCancelRoom={handleCancelRoom}
            onBack={() => setScreen(editorReturn)}
            onUpdateQuote={handleUpdateQuote}
            onUpdateClient={updateClient}
            onCompleteProfile={() => { setSettingsReturn(Screen.QUOTE_EDITOR); setScreen(Screen.SETTINGS); }}
          />
        )}

        {screen === Screen.SETTINGS && (
          <SettingsScreen
            theme={theme}
            setTheme={setTheme}
            onBack={() => { const back = settingsReturn === Screen.QUOTE_EDITOR && selectedQuote ? Screen.QUOTE_EDITOR : Screen.DASHBOARD; setSettingsReturn(null); setScreen(back); }}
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
        </React.Suspense>
        </ChunkErrorBoundary>
      </main>

      <ConfirmationModal
        isOpen={modalConfig.isOpen}
        title={modalConfig.title}
        message={modalConfig.message}
        confirmLabel={modalConfig.confirmLabel}
        isDanger={modalConfig.isDanger}
        onConfirm={modalConfig.onConfirm}
        onCancel={cancelModal}
      />
    </AppLayout>
  );
};