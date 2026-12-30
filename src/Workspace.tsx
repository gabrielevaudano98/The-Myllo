// The signed-in workspace (#58 C2): its own chunk, so the sign-in screen paints from a small first
// download. App starts loading it right after the first paint, so a signed-in start does not wait.
// Outbox operations (0.0.4 P1-C, #53, #54, #64, #57) are registered here, before anything in this
// chunk can replay the queue: the offline engine is reachable only through this module.
import './services/outbox/revisionOps';
import './services/outbox/catalogOps';
import './services/outbox/followUpOps';
import './services/outbox/shareOps';
import './services/outbox/workSiteOps';
import './services/outbox/clientNoteOps';
import { customerMatches } from './domain/customer';
import { CrmContext } from './contexts/CrmContext';
import { NotesContext } from './contexts/NotesContext';
import { useSession } from './contexts/SessionContext';
import { deleteClientConfirmation, deleteQuoteConfirmation } from './domain/deleteConfirmation';
import { matchKey, quoteKey, quoteLabel } from './domain/quote';
import { persistSort, readSort, sortClients, type SortOption } from './domain/clientSort';
import { inlineClientInfo } from './domain/quoteArchive';
import type { NewQuoteDraft, NewQuoteTarget, QuoteCopySource } from './components/NewQuoteDialog';
import { commitLocal, saveFailed, type SaveOutcome } from './domain/saveOutcome';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType, type Cantiere, type ClientNote, type QuoteTemplate } from '../types';
import type { SettingsEntryId } from './components/SettingsPageEntries';
import AppLayout from './components/AppLayout';
import { ConfirmationModal } from './components/ConfirmationModal';
import { InlineStatus, Skeleton, Button } from '../components/ui';
import { useAuth } from './hooks/useAuth';
import { useRole } from './hooks/useRole';
import { useClientData } from './hooks/useClientData';
import { useQuoteDetail } from './hooks/useQuoteDetail';
import { isQuoteShell } from './domain/quoteIndex';
import { Dashboard } from './pages/Dashboard';
import { ClientDetails } from './pages/ClientDetails';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { NewQuoteDialog } from './components/NewQuoteDialog';
import { ClientForm } from './components/ClientForm';
import { useMobileEnhancements } from './hooks/useMobileEnhancements';
import * as offline from './services/offline';
import { createSaveGuard, executeSettingsCommand, saveFeedback, type SettingsCommand, type SaveOutcome as SettingsSaveOutcome } from './domain/settingsSave';
import { activeRole } from './services/workspace';
import { FeatureErrorBoundary } from './components/ErrorBoundary';
import { errorMessage } from './services/errors';
import { importWithRetry } from './services/chunkRecovery';
import { DEFAULT_SETTINGS } from './constants/defaults';
import toast from 'react-hot-toast';
import { readThemePreference, persistThemePreference, resolveTheme, applyTheme, type ThemePreference } from './utils/theme';
import { useWorkspaceRouter } from './navigation/useWorkspaceRouter';
import { backTarget, destinationLabel, documentTitle, formatRoute, isSectionRoot, roomRouteFallback, sectionRoot, type LabelLookup, type Route, type Section } from './navigation/routes';
import { persistOnboardingHidden, readLastQuote, readOnboardingHidden, rememberLastQuote } from './domain/home';

import { Waiting } from './App';

const QuoteEditor = React.lazy(() => importWithRetry(() => import('./pages/QuoteEditor')).then(m => ({ default: m.QuoteEditor })));
const SettingsScreen = React.lazy(() => importWithRetry(() => import('./pages/SettingsScreen')).then(m => ({ default: m.SettingsScreen })));
const SettingsFrame = React.lazy(() => importWithRetry(() => import('./components/SettingsFrame')).then(m => ({ default: m.SettingsFrame })));
const ModulesSettings = React.lazy(() => importWithRetry(() => import('./pages/ModulesSettings')).then(m => ({ default: m.ModulesSettings })));
const TrashScreen = React.lazy(() => importWithRetry(() => import('./pages/TrashScreen')).then(m => ({ default: m.TrashScreen })));
const PdfStyleScreen = React.lazy(() => importWithRetry(() => import('./pages/PdfStyleScreen')).then(m => ({ default: m.PdfStyleScreen })));
const CatalogScreen = React.lazy(() => importWithRetry(() => import('./pages/CatalogScreen')).then(m => ({ default: m.CatalogScreen })));
const InviteScreen = React.lazy(() => importWithRetry(() => import('./pages/InviteScreen')).then(m => ({ default: m.InviteScreen })));
const WorkSitesScreen = React.lazy(() => importWithRetry(() => import('./pages/WorkSitesScreen')).then(m => ({ default: m.WorkSitesScreen })));
const QuotePhotosScreen = React.lazy(() => importWithRetry(() => import('./pages/QuotePhotosScreen')).then(m => ({ default: m.QuotePhotosScreen })));
const AndamentoScreen = React.lazy(() => importWithRetry(() => import('./pages/AndamentoScreen')).then(m => ({ default: m.AndamentoScreen })));
const TasksScreen = React.lazy(() => importWithRetry(() => import('./pages/TasksScreen')).then(m => ({ default: m.TasksScreen })));
const ImportExportScreen = React.lazy(() => importWithRetry(() => import('./pages/ImportExportScreen')).then(m => ({ default: m.ImportExportScreen })));

/** Shell-level loading: navigation stays usable, content shows a skeleton (#42). */
function ArchiveLoading() {
  return <div className="workspace-loading">
    <InlineStatus quiet>Apertura dell’archivio…</InlineStatus>
    <Skeleton lines={1} className="workspace-loading__title" />
    <Skeleton lines={3} />
    <Skeleton lines={3} />
  </div>;
}

const FEATURE_LABELS: Partial<Record<Route['name'], string>> = {
  home: 'Home', clients: 'Clienti', quotes: 'Preventivi', quote: 'Preventivo', room: 'Preventivo',
  client: 'Cliente', 'client-new': 'Nuovo cliente', 'client-edit': 'Cliente', settings: 'Impostazioni', modules: 'Testi pronti', trash: 'Eliminati',
  catalog: 'I miei prezzi', 'pdf-style': 'Aspetto del PDF', 'import-export': 'Importa, esporta e privacy', invite: 'Invito',
  'client-sites': 'Cantieri', site: 'Cantiere', 'quote-photos': 'Prima e dopo', stats: 'Andamento', tasks: 'Attività',
};
const featureLabel = (name: Route['name']) => FEATURE_LABELS[name] ?? 'Questa schermata';

const linkGoogle = () => new URLSearchParams(location.search).get('auth') === 'link-google';
const ARCHIVE_ROUTES = new Set<Route['name']>(['home', 'clients', 'quotes', 'stats', 'tasks']);

const Workspace: React.FC = () => {
  const { isOwner } = useRole();
  useMobileEnhancements();

  const { isAuthenticated, userId } = useAuth();
  // Mounted only with an identity; a provisional one (#58 C2) already opens the local archive.
  const { provisional } = useSession();
  useEffect(() => {
    if (userId && !provisional && navigator.onLine) void import('./services/pushDevice').then(push => push.refreshPush(userId)).catch(() => {});
  }, [userId, provisional]);
  const router = useWorkspaceRouter(linkGoogle() ? { name: 'settings', page: 'account' } : undefined);
  const { route, navigate, back } = router;

  const [companySettings, setCompanySettings] = useState<CompanySettings>(() => ({ ...DEFAULT_SETTINGS }));

  const handleSettingsLoaded = useCallback((loadedSettings: CompanySettings) => {
    setCompanySettings(prev => ({ ...prev, ...loadedSettings }));
  }, []);

  const {
    clients,
    isDataLoading, dataError, retryData, storageUpdateRequired,
    handleCreateClient: createClient,
    handleUpdateClient: updateClient,
    handleDeleteClient: deleteClient,
    handleCreateQuote: createQuote,
    handleUpdateQuote: updateQuote,
    handleRenameQuote: renameQuote,
    quoteDocument,
    handleDeleteQuote: deleteQuote,
    loadQuoteDetail,
  } = useClientData(handleSettingsLoaded, ARCHIVE_ROUTES.has(route.name));

  // Archive filters live here, so they survive opening a document and coming back (#41).
  const [reloadAsk, setReloadAsk] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>(() => readSort(userId));
  const changeSort = useCallback((v: SortOption) => { setSortOption(v); persistSort(userId, v); }, [userId]);

  const [lastQuoteId, setLastQuoteId] = useState(() => readLastQuote(userId));
  const [onboardingHidden, setOnboardingHidden] = useState(() => readOnboardingHidden(userId));
  const [newQuote, setNewQuote] = useState<{ open: boolean; clientId: string | null; draft?: NewQuoteDraft }>({ open: false, clientId: null });
  const [copying, setCopying] = useState<QuoteCopySource | null>(null);
  /** The quote that waits while its client is written in the full form. */
  const [waitingQuote, setWaitingQuote] = useState<{ draft: NewQuoteDraft; from: string; clientId: string | null } | null>(null);
  const waitingRef = useRef(waitingQuote);
  waitingRef.current = waitingQuote;
  // Back where it was started, however the form was left: the sheet opens again with what was chosen.
  useEffect(() => {
    const waiting = waitingRef.current;
    if (!waiting || route.name === 'client-new') return;
    setWaitingQuote(null);
    if (route.name === waiting.from) setNewQuote({ open: true, clientId: waiting.clientId, draft: waiting.draft });
  }, [route.name]);

  const [modalConfig, setModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    isDanger?: boolean;
    confirmLabel?: string;
    details?: string[];
    alternative?: { label: string; onSelect: () => void };
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const [theme, setTheme] = useState<ThemePreference>(readThemePreference);
  useEffect(() => {
    applyTheme(resolveTheme(theme));
    persistThemePreference(theme);
    if (theme !== 'system' || typeof matchMedia !== 'function') return;
    const query = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => applyTheme(resolveTheme('system'));
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, [theme]);

  // The URL names the resource; the client of a quote is found from the archive.
  const routeClientId = route.name === 'client' || route.name === 'client-edit' || route.name === 'client-sites' || route.name === 'site' ? route.clientId : null;
  const routeQuoteId = route.name === 'quote' || route.name === 'room' || route.name === 'quote-photos' ? route.quoteId : null;
  const selectedClient = useMemo(() => routeClientId
    ? clients.find(c => c.info.id === routeClientId) ?? null
    : routeQuoteId ? clients.find(c => c.quotes.some(q => q.id === routeQuoteId)) ?? null : null,
  [clients, routeClientId, routeQuoteId]);
  const selectedQuote = routeQuoteId ? selectedClient?.quotes.find(q => q.id === routeQuoteId) ?? null : null;
  // #58a: a quote known only from the list index is read before the editor opens.
  const quoteDetail = useQuoteDetail(selectedClient?.info.id, selectedQuote, loadQuoteDetail);
  // A room URL the quote cannot show goes to the quote itself (replace: Back skips it).
  const roomFallback = selectedQuote && !isQuoteShell(selectedQuote) && !isDataLoading
    ? roomRouteFallback(route, { acceptsRooms: selectedQuote.type === QuoteType.INTERNI, rooms: selectedQuote.rooms ?? [] })
    : null;
  const roomFallbackHash = roomFallback ? formatRoute(roomFallback) : null;
  useEffect(() => {
    if (roomFallback) navigate(roomFallback, { replace: true, force: true });
  }, [roomFallbackHash]); // eslint-disable-line react-hooks/exhaustive-deps
  const roomFormOpen = route.name === 'room' && !roomFallback;
  const editingRoomId = route.name === 'room' && !roomFallback ? route.roomId : null;

  // #55: an operation refused for permission is dropped by the replay; say so once, in Italian.
  useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent<offline.SyncDroppedNotice>).detail;
      if (detail?.message) toast.error(detail.message, { id: `sync-dropped-${detail.type}`, duration: 8000 });
    };
    window.addEventListener(offline.SYNC_DROPPED_EVENT, show);
    return () => window.removeEventListener(offline.SYNC_DROPPED_EVENT, show);
  }, []);

  // #61: photos go to the storage in the background (nothing happens while it is not configured).
  // The open quote is never written under its editor: the editor applies the link itself.
  const openQuoteId = useRef<string | null>(null);
  openQuoteId.current = routeQuoteId;
  useEffect(() => {
    // Uploads wait for a verified session: a provisional identity only reads the device.
    if (!userId || provisional) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void importWithRetry(() => import('./services/attachments/migrator')).then(({ startPhotoSync }) => {
      if (cancelled) return;
      stop = startPhotoSync(userId, {
        isBusy: id => id === openQuoteId.current,
        onBusyLink: link => window.dispatchEvent(new CustomEvent('myllo:photo-link', { detail: link })),
      });
    }).catch(() => { /* chunk unavailable offline: the next start tries again */ });
    return () => { cancelled = true; stop?.(); };
  }, [userId, provisional]);

  // Full archive (not the search-filtered list) so duplicate hints see every client.
  const clientInfos = useMemo(() => clients.map(c => c.info), [clients]);

  const lookup: LabelLookup = useMemo(() => ({
    ready: !isDataLoading,
    clientName: id => clients.find(c => c.info.id === id)?.info.name,
    quoteLabel: id => {
      for (const c of clients) {
        const q = c.quotes.find(item => item.id === id);
        if (q) return q.subject || `Preventivo ${quoteLabel(q)}`;
      }
      return undefined;
    },
  }), [clients, isDataLoading]);

  useEffect(() => { document.title = documentTitle(route, lookup); }, [route, lookup]);

  useEffect(() => {
    if (!selectedQuote) return;
    rememberLastQuote(userId, selectedQuote.id);
    setLastQuoteId(selectedQuote.id);
  }, [selectedQuote?.id, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** «‹ Preventivi», «‹ Maria Rossi»: the name of where Back goes. Null on a section root opened from the nav. */
  const target = backTarget(route, router.entry);
  const backLabel = target ? destinationLabel(target.route, lookup) : null;
  const rootBackLabel = target && !isSectionRoot(target.route) ? backLabel : null;

  // Sort once per list/order change and only filter while typing: filtering keeps the order (#49).
  const sortedClients = useMemo(() => sortClients(clients, sortOption), [clients, sortOption]);
  const filteredClients = useMemo(() => {
    const term = matchKey(searchTerm);
    return sortedClients.filter(({ info, quotes }) =>
      customerMatches(info, searchTerm) ||
      quotes.some(q => quoteKey(q).includes(term)));
  }, [sortedClients, searchTerm]);

  const modalTrigger = useRef<HTMLElement | null>(null);
  const closeModal = () => setModalConfig(p => ({ ...p, isOpen: false }));
  const cancelModal = () => {
    closeModal();
    const trigger = modalTrigger.current;
    modalTrigger.current = null;
    if (trigger?.isConnected) setTimeout(() => trigger.focus(), 0);
  };
  const showConfirm = (title: string, message: string, onConfirm: () => void, isDanger = false, confirmLabel = 'Conferma',
    extra: { details?: string[]; alternative?: { label: string; onSelect: () => void } } = {}) => {
    modalTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setModalConfig({ isOpen: true, title, message, onConfirm: () => { closeModal(); void Promise.resolve().then(onConfirm).catch(e => toast.error(errorMessage(e))); }, isDanger, confirmLabel, ...extra });
  };

  const openClient = (clientId: string) => navigate({ name: 'client', clientId });
  const openQuote = (quoteId: string) => navigate({ name: 'quote', quoteId });
  /** The page where a task was written. */
  const openTask = ({ clientId, siteId, quoteId }: ClientNote) => quoteId ? openQuote(quoteId) : siteId ? navigate({ name: 'site', clientId, siteId }) : openClient(clientId);
  const openNewQuote = (clientId: string | null = null) => setNewQuote({ open: true, clientId });

  const handleCreateClient = async (info: ClientInfo) => {
    const client = await createClient(info);
    setSearchTerm('');
    // The form is done: replace it, so Back from the new client returns to where the form was opened.
    navigate({ name: 'client', clientId: client.id }, { replace: true, force: true });
    return client.id;
  };

  // «Salva e fai il preventivo»: same save, then the new-quote sheet with that client already chosen.
  const handleCreateClientAndQuote = async (info: ClientInfo) => openNewQuote(await handleCreateClient(info));

  const handleNewClientForQuote = (draft: NewQuoteDraft) => {
    setWaitingQuote({ draft, from: route.name, clientId: null });
    setNewQuote({ open: false, clientId: null });
    navigate({ name: 'client-new' }, { force: true });
  };
  const returnToQuote = (clientId: string | null) => {
    setWaitingQuote(waiting => waiting && { ...waiting, clientId });
    back({ force: true });
  };

  const handleUpdateClient = async (info: ClientInfo) => {
    await updateClient(info);
    back({ force: true });
  };

  const requestDeleteClient = (clientId: string) => {
    const clientToDelete = clients.find(c => c.info.id === clientId);
    if (!clientToDelete) return;
    const c = deleteClientConfirmation(clientToDelete, offline.serverKeepsTrash());
    showConfirm(c.title, c.message, async () => {
      if (routeClientId === clientId) navigate({ name: 'clients' }, { replace: true, force: true });
      await deleteClient(clientId);
    }, true, c.confirmLabel, {
      details: c.details,
      alternative: c.alternativeLabel ? { label: c.alternativeLabel, onSelect: () => { cancelModal(); openClient(clientId); } } : undefined,
    });
  };

  // «Da modello» (#54) brings the template body; otherwise the company's «Documento e condizioni».
  // domain/templates is loaded only when a template or a copy is used (initial bundle budget).
  const startingContent = async (template?: QuoteTemplate): Promise<Partial<Quote>> => {
    if (!template) return companySettings.pricingDefaults ? { pricing: companySettings.pricingDefaults } : {};
    const { quoteFromTemplate } = await importWithRetry(() => import('./domain/templates'));
    const { id: _id, createdAt: _created, date: _date, subject: _subject, ...body } = quoteFromTemplate(template);
    return { pricing: companySettings.pricingDefaults, ...body };
  };
  const handleCreateQuote = async (type: QuoteType, subject?: string, template?: QuoteTemplate) => {
    if (!selectedClient) return;
    const created = await createQuote(selectedClient.info.id, type, subject, undefined, await startingContent(template));
    navigate({ name: 'quote', quoteId: created.id }, { force: true });
  };

  // One new-quote flow (#39, #42) from Home, the archives and the client row menu: an existing
  // client, or a new one with name and optional phone. The router decides where the editor returns (#41).
  const handleCreateQuoteFor = async (target: NewQuoteTarget, type: QuoteType, subject?: string, template?: QuoteTemplate) => {
    const clientId = target.kind === 'existing' ? target.clientId : (await createClient(inlineClientInfo(target.id, target.name, target.phone))).id;
    const created = await createQuote(clientId, type, subject, undefined, await startingContent(template));
    setNewQuote({ open: false, clientId: null });
    navigate({ name: 'quote', quoteId: created.id }, { force: true });
  };

  // «Duplica preventivo» (#54): same client, new number and date; status starts from draft.
  const handleDuplicateQuote = async (clientId: string, listed: Quote) => {
    const source = await quoteDocument(clientId, listed.id);
    if (!source) return;
    const { duplicateQuote } = await importWithRetry(() => import('./domain/templates'));
    const { id: _id, createdAt: _created, date: _date, ...body } = duplicateQuote(source, { sameClient: true });
    const created = await createQuote(clientId, source.type, body.subject, undefined, body);
    navigate({ name: 'quote', quoteId: created.id }, { force: true });
  };

  // «Crea una copia» from the open quote: the same client unless another one is chosen in the sheet.
  const openCopy = async (clientId: string, quote: Quote) => {
    try {
      const { copyTitle } = await importWithRetry(() => import('./domain/templates'));
      const info = clients.find(c => c.info.id === clientId)?.info;
      setCopying({ quoteId: quote.id, type: quote.type, clientId, title: quote.subject ?? '', otherTitle: copyTitle(quote, info) });
    } catch (error) { toast.error(errorMessage(error)); }
  };
  const handleCopyQuote = async (from: QuoteCopySource, target: NewQuoteTarget, subject?: string) => {
    const source = await quoteDocument(from.clientId, from.quoteId);
    if (!source) throw new Error('Preventivo non disponibile');
    const { duplicateQuote } = await importWithRetry(() => import('./domain/templates'));
    const sameClient = target.kind === 'existing' && target.clientId === from.clientId;
    const { id: _id, createdAt: _created, date: _date, subject: _subject, ...body } = duplicateQuote(source,
      { sameClient, sourceClient: clients.find(c => c.info.id === from.clientId)?.info });
    const clientId = target.kind === 'existing' ? target.clientId : (await createClient(inlineClientInfo(target.id, target.name, target.phone))).id;
    const created = await createQuote(clientId, source.type, subject, undefined, body);
    setCopying(null);
    navigate({ name: 'quote', quoteId: created.id }, { force: true });
    toast.success('Copia creata: ora sei nella nuova bozza.');
  };

  // «Nuovo preventivo qui» from a cantiere (#62): the quote starts linked to it (address copied).
  const handleCreateQuoteAtSite = async (site: Cantiere, type: QuoteType) => {
    const { linkQuoteToSite } = await importWithRetry(() => import('./domain/workSites'));
    const content = await startingContent();
    const workSite = linkQuoteToSite({ workSite: undefined } as unknown as Quote, site).workSite;
    const created = await createQuote(site.clientId, type, undefined, undefined, { ...content, workSite });
    navigate({ name: 'quote', quoteId: created.id }, { force: true });
  };

  const requestDeleteQuoteOf = (clientId: string, quoteId: string) => {
    const owner = clients.find(c => c.info.id === clientId);
    const quoteToDelete = owner?.quotes.find(q => q.id === quoteId);
    if (!owner || !quoteToDelete) return;
    const c = deleteQuoteConfirmation(quoteToDelete, owner.info.name, offline.serverKeepsTrash());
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
  // `close: false` keeps the form open (the room is saved before its copy, #43): the form
  // closes exactly once, after the last write.
  const handleSaveRoom = useCallback(async (quote: Quote, options?: { close?: boolean }): Promise<SaveOutcome> => {
    if (!selectedClient) return saveFailed('Cliente non disponibile. Riapri il preventivo e riprova.');
    const outcome = await commitLocal(() => updateQuote(selectedClient.info.id, quote), navigator.onLine);
    if (!outcome.ok) return outcome;
    if (options?.close !== false) back({ force: true });
    return outcome;
  }, [selectedClient, updateQuote, back]);

  const handleEditRoom = (room: CalculatedRoom) => { if (routeQuoteId) navigate({ name: 'room', quoteId: routeQuoteId, roomId: room.id }, { force: true }); };
  const handleAddRoom = () => { if (routeQuoteId) navigate({ name: 'room', quoteId: routeQuoteId, roomId: null }, { force: true }); };
  const handleCancelRoom = () => back({ force: true });

  const settingsRef = useRef(companySettings);
  useEffect(() => { settingsRef.current = companySettings; }, [companySettings]);
  const saveGuard = useRef(createSaveGuard()).current;
  const handleSaveSettings = useCallback((command: SettingsCommand): Promise<SettingsSaveOutcome> => saveGuard(async () => {
    const outcome = await executeSettingsCommand(
      { userId: isAuthenticated ? userId : null, online: navigator.onLine, allowed: !userId || activeRole(userId) === 'owner', stage: offline.stageSettings, scheduleSync: offline.scheduleSync },
      settingsRef.current, command);
    // Side effects run after the awaited write, never inside a state setter.
    if (outcome.kind === 'saved') { settingsRef.current = outcome.settings; setCompanySettings(outcome.settings); }
    const feedback = saveFeedback(outcome);
    // One message at a time: some choices are saved one after the other.
    if (feedback.tone === 'success') toast.success(feedback.message, { id: 'settings-save' }); else toast.error(feedback.message, { id: 'settings-save' });
    return outcome;
  }), [saveGuard, isAuthenticated, userId]);

  /** Bottom/top navigation: a tab opens its root; the current root's tab scrolls back to the top. */
  const goSection = (next: Section) => {
    if (next === router.section && isSectionRoot(route)) { window.scrollTo({ top: 0 }); return; }
    navigate(sectionRoot[next]);
  };

  const hideOnboarding = () => { setOnboardingHidden(true); persistOnboardingHidden(userId, true); };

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

  const loading = isDataLoading;
  const missing = (kind: 'quote' | 'client' | 'page') => {
    const unreadable = kind === 'quote' && routeQuoteId && clients.some(c => c.unreadableQuotes?.some(u => u.id === routeQuoteId));
    const root: Route = kind === 'quote' ? { name: 'quotes' } : kind === 'client' ? { name: 'clients' } : { name: 'home' };
    return <NotFound kind={unreadable ? 'unreadable-quote' : kind} onRecover={() => navigate(root, { replace: true, force: true })} />;
  };

  /** A topic of Impostazioni with a screen of its own: same sidebar as the others. */
  const inSettings = (current: SettingsEntryId, content: React.ReactNode) =>
    <SettingsFrame current={current} settings={companySettings} onOpen={navigate}>{content}</SettingsFrame>;

  const screen = (() => {
    // Home opens at once with what needs no archive (#58 C2); the other screens keep the skeleton.
    if (loading && route.name !== 'home') return <ArchiveLoading />;
    switch (route.name) {
      case 'home':
        return <Home loading={loading} clients={clients} settings={companySettings} lastQuoteId={lastQuoteId}
          onboardingHidden={onboardingHidden} onHideOnboarding={hideOnboarding}
          onNewQuote={() => openNewQuote()} onNewClient={() => navigate({ name: 'client-new' })}
          onOpenQuote={openQuote} onOpenClient={openClient}
          onOpenProfile={() => navigate({ name: 'settings', page: 'azienda' })}
          onShowQuotes={() => navigate({ name: 'quotes' })} onShowClients={() => navigate({ name: 'clients' })}
          onOpenStats={() => navigate({ name: 'stats' })} onOpenTasks={() => navigate({ name: 'tasks' })} onOpenTask={openTask} />;
      case 'clients':
      case 'quotes':
        return <Dashboard documents={route.name === 'quotes'}
          setDocuments={value => navigate({ name: value ? 'quotes' : 'clients' })}
          onOpenQuote={id => openQuote(id)}
          onUpdateClient={updateClient}
          filteredClients={filteredClients}
          clients={clients}
          preferenceScope={userId}
          companyName={companySettings.name}
          onCreateQuote={handleCreateQuoteFor}
          onDeleteQuote={requestDeleteQuoteOf}
          onDuplicateQuote={handleDuplicateQuote}
          onRenameQuote={renameQuote}
          onEditClient={clientId => navigate({ name: 'client-edit', clientId })}
          onNewClientForQuote={handleNewClientForQuote}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          sortOption={sortOption}
          setSortOption={changeSort}
          onCreateClient={() => navigate({ name: 'client-new' })}
          onImportClients={isOwner ? () => navigate({ name: 'import-export' }) : undefined}
          onOpenClient={openClient}
          onDeleteClient={requestDeleteClient}
        />;
      case 'client-new':
      case 'client-edit':
        if (route.name === 'client-edit' && !selectedClient) return missing('client');
        return <div className="max-w-4xl mx-auto">
          <ClientForm
            initialData={route.name === 'client-edit' && selectedClient ? selectedClient.info : undefined}
            existingClients={clientInfos}
            onSave={route.name === 'client-edit' ? handleUpdateClient
              : waitingQuote ? async info => { const client = await createClient(info); setSearchTerm(''); returnToQuote(client.id); }
              : async info => { await handleCreateClient(info); }}
            initialName={waitingQuote?.draft.name}
            backLabel={waitingQuote && route.name === 'client-new' ? 'Torna al preventivo da fare' : undefined}
            onSaveAndQuote={route.name === 'client-edit' || waitingQuote ? undefined : handleCreateClientAndQuote}
            // The form confirms unsaved changes itself; the duplicate replaces the form in history.
            onOpenExisting={client => waitingQuote ? returnToQuote(client.id) : navigate({ name: 'client', clientId: client.id }, { replace: true, force: true })}
            onCancel={() => back({ force: true })}
          />
        </div>;
      case 'client':
        if (!selectedClient) return missing('client');
        return <ClientDetails
          client={selectedClient}
          backLabel={backLabel ?? 'Clienti'}
          companyName={companySettings.name}
          onBack={() => back({ force: true })}
          onEditClient={() => navigate({ name: 'client-edit', clientId: selectedClient.info.id })}
          onCreateQuote={(type, subject, template) => handleCreateQuote(type, subject, template)}
          onOpenQuote={openQuote}
          onDeleteQuote={requestDeleteQuote}
          onDeleteClient={() => requestDeleteClient(selectedClient.info.id)}
          onDuplicateQuote={selectedClient ? quote => handleDuplicateQuote(selectedClient.info.id, quote) : undefined}
          onRenameQuote={(quoteId, subject) => renameQuote(selectedClient.info.id, quoteId, subject)}
          onOpenSites={site => navigate(site ? { name: 'site', clientId: site.clientId, siteId: site.id } : { name: 'client-sites', clientId: selectedClient.info.id })}
          onOpenSite={siteId => navigate({ name: 'site', clientId: selectedClient.info.id, siteId })}
        />;
      case 'client-sites':
      case 'site':
        if (!selectedClient) return missing('client');
        return <WorkSitesScreen client={selectedClient} siteId={route.name === 'site' ? route.siteId : undefined}
          backLabel={backLabel ?? selectedClient.info.name} onBack={() => back({ force: true })}
          onOpenSite={site => navigate({ name: 'site', clientId: site.clientId, siteId: site.id })}
          onOpenQuote={openQuote} onOpenPhotos={quoteId => navigate({ name: 'quote-photos', quoteId })}
          onNewQuote={handleCreateQuoteAtSite} />;
      case 'stats':
        return <AndamentoScreen clients={clients} backLabel={rootBackLabel ?? backLabel} onBack={() => back({ force: true, fallback: { name: 'home' } })} onOpenQuote={openQuote} />;
      case 'tasks':
        return <TasksScreen clients={clients} backLabel={rootBackLabel ?? backLabel} onBack={() => back({ force: true, fallback: { name: 'home' } })} onOpenTask={openTask} />;
      case 'quote-photos':
      case 'quote':
      case 'room':
        if (!selectedQuote || !selectedClient) return missing('quote');
        if (quoteDetail.state === 'missing') return missing('quote');
        if (quoteDetail.state !== 'ready') return <div className="workspace-loading">
          <InlineStatus tone={quoteDetail.state === 'offline' ? 'offline' : quoteDetail.state === 'error' ? 'danger' : 'info'} quiet={quoteDetail.state === 'loading'}
            action={quoteDetail.state === 'offline' || quoteDetail.state === 'error' ? <Button onClick={quoteDetail.retry}>Riprova</Button> : undefined}>
            {quoteDetail.message}
          </InlineStatus>
          {quoteDetail.state === 'loading' && <Skeleton lines={3} />}
        </div>;
        if (route.name === 'quote-photos') return <QuotePhotosScreen key={selectedQuote.id} quote={selectedQuote} clientName={selectedClient.info.name}
          backLabel={backLabel ?? 'Preventivo'} onBack={() => back({ force: true })} onUpdateQuote={handleUpdateQuote} />;
        return <QuoteEditor key={selectedQuote.id}
          selectedQuote={selectedQuote}
          selectedClientInfo={selectedClient.info}
          companySettings={companySettings}
          editingRoomId={editingRoomId}
          isRoomFormActive={roomFormOpen}
          backLabel={route.name === 'quote' ? backLabel ?? 'Preventivi' : 'Preventivi'}
          onAddRoom={handleAddRoom}
          onEditRoom={handleEditRoom}
          onSaveRoom={handleSaveRoom}
          onCancelRoom={handleCancelRoom}
          onBack={() => back({ force: true })}
          onUpdateQuote={handleUpdateQuote}
          onUpdateClient={updateClient}
          onOpenClient={() => navigate({ name: 'client', clientId: selectedClient.info.id }, { force: true })}
          onOpenPhotos={() => navigate({ name: 'quote-photos', quoteId: selectedQuote.id }, { force: true })}
          onCopy={() => void openCopy(selectedClient.info.id, selectedQuote)}
          onCompleteProfile={() => navigate({ name: 'settings', page: 'azienda' }, { force: true })}
          onChangeAppearance={isOwner ? () => navigate({ name: 'pdf-style' }, { force: true }) : undefined}
        />;
      case 'settings':
        return <SettingsScreen
          theme={theme}
          setTheme={setTheme}
          page={route.page}
          backLabel={route.page ? backLabel : rootBackLabel}
          onBack={() => back({ fallback: { name: 'home' } })}
          onOpen={navigate}
          settings={companySettings}
          onSaveSettings={handleSaveSettings}
        />;
      case 'modules':
        return inSettings('moduli', <ModulesSettings
          settings={companySettings}
          onSaveSettings={handleSaveSettings}
          backLabel={backLabel ?? undefined}
          onBack={() => back({ force: true })}
        />);
      case 'trash':
        return inSettings('eliminati', <TrashScreen
          userId={userId}
          liveClients={clientInfos}
          backLabel={backLabel ?? undefined}
          onBack={() => back({ force: true })}
        />);
      case 'catalog':
        return inSettings('prezzi', <CatalogScreen backLabel={backLabel ?? undefined} onBack={() => back({ force: true })} />);
      case 'pdf-style':
        return inSettings('aspetto-pdf', <PdfStyleScreen settings={companySettings} onSaveSettings={handleSaveSettings} backLabel={backLabel ?? 'Impostazioni'}
          onBack={() => back()} onOpenCompany={() => navigate({ name: 'settings', page: 'azienda' })} />);
      case 'import-export':
        return inSettings('dati', <ImportExportScreen company={companySettings} backLabel={backLabel ?? undefined} onBack={() => back({ force: true })} />);
      case 'invite':
        return <InviteScreen onBack={() => back({ force: true })} />;
      case 'not-found':
        return missing('page');
    }
  })();

  return (
    <CrmContext.Provider value={companySettings.crm !== false}><NotesContext.Provider value={companySettings.notes !== false}>
    <AppLayout section={router.section} onNavigate={goSection}>
      <main id="workspace-main" tabIndex={-1} className="workspace-main safe-main" data-route={route.name}>
        <FeatureErrorBoundary key={route.name === 'room' ? 'quote' : route.name} feature={featureLabel(route.name)}
          onHome={() => navigate({ name: 'home' }, { replace: true, force: true })}>
        <React.Suspense fallback={<Waiting label="Caricamento…" />}>
        {storageUpdateRequired && <InlineStatus tone="warning" live="assertive" className="mb-4"
          action={<Button variant="outline" onClick={() => setReloadAsk(true)}>Ricarica Myllo</Button>}>
          Un’altra scheda sta aggiornando l’archivio locale. I nuovi salvataggi non sono disponibili fino alla ricarica. Verifica prima le modifiche non salvate.
        </InlineStatus>}
        {screen}
        </React.Suspense>
        </FeatureErrorBoundary>
      </main>

      <NewQuoteDialog open={newQuote.open} clients={clients} clientId={newQuote.clientId} draft={newQuote.draft} onNewClient={handleNewClientForQuote}
        onClose={() => setNewQuote({ open: false, clientId: null })} onCreate={handleCreateQuoteFor} />
      <NewQuoteDialog open={!!copying} copy={copying ?? undefined} clients={clients} clientId={copying?.clientId}
        onClose={() => setCopying(null)} onCreate={(target, _type, subject) => copying ? handleCopyQuote(copying, target, subject) : undefined} />

      <ConfirmationModal
        isOpen={modalConfig.isOpen}
        title={modalConfig.title}
        message={modalConfig.message}
        confirmLabel={modalConfig.confirmLabel}
        isDanger={modalConfig.isDanger}
        details={modalConfig.details}
        alternative={modalConfig.alternative}
        onConfirm={modalConfig.onConfirm}
        onCancel={cancelModal}
      />

      <ConfirmationModal
        isOpen={reloadAsk}
        title="Ricaricare Myllo?"
        message="Le modifiche non salvate andranno perse."
        confirmLabel="Ricarica Myllo"
        isDanger
        onConfirm={() => window.location.reload()}
        onCancel={() => setReloadAsk(false)}
      />

      <ConfirmationModal
        isOpen={!!router.pending}
        title="Uscire senza salvare?"
        message="Le modifiche non salvate in questa schermata andranno perse."
        confirmLabel="Esci senza salvare"
        isDanger
        onConfirm={() => router.pending?.confirm()}
        onCancel={() => router.pending?.cancel()}
      />
    </AppLayout>
    </NotesContext.Provider></CrmContext.Provider>
  );
};

export default Workspace;
