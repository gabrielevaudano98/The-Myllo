import type { RowCatalog } from '../../src/hooks/useQuoteCatalog';
import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import { SessionContext } from '../../src/contexts/SessionContext';
import { Login } from '../../src/pages/Login';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { QuoteEditor } from '../../src/pages/QuoteEditor';
import { SettingsScreen } from '../../src/pages/SettingsScreen';
import { PdfStyleScreen } from '../../src/pages/PdfStyleScreen';
import { ModulesSettings } from '../../src/pages/ModulesSettings';
import { SettingsFrame } from '../../src/components/SettingsFrame';
import { RoomForm } from '../../src/components/RoomForm';
import { NewQuoteDialog } from '../../src/components/NewQuoteDialog';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { executeSettingsCommand } from '../../src/domain/settingsSave';
import { QuoteType, type Client, type ClientInfo, type Quote } from '../../types';
import AppLayout from '../../src/components/AppLayout';
import { ConfirmationModal } from '../../src/components/ConfirmationModal';
import { useWorkspaceRouter } from '../../src/navigation/useWorkspaceRouter';
import { backTarget, destinationLabel, sectionRoot, type SettingsPageId } from '../../src/navigation/routes';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Deterministic, synthetic-only screens for the pixel regression suite (npm run test:visual).
// ?view=login|archive|quotes|room|quote|client|dialog|settings, &theme=dark, &long (stress text), &error.
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'archive';
const long = params.has('long');
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');

const longName = 'Maria Giulia Rossi-Bianchi Esempio Sintetico di Castelnuovo Don Bosco Demo';
const longSubject = 'Restauro completo di pareti, soffitti e serramenti dell’appartamento di prova al terzo piano con scala condominiale';
const info: ClientInfo = {
  id: 'fx-client', name: long ? longName : 'Maria Rossi', city: 'Torino', phone: '+39 000 1234567',
  email: 'maria@example.invalid', address: 'Via di prova 1', zip: '10100', province: 'TO', taxId: '', createdAt: '2025-01-01',
  pdfLanguage: 'it',
};
const client = { info, quotes: [
  { id: 'q1', subject: long ? longSubject : 'Lavori di tinteggiatura', quoteNumber: '2025/01-42', date: '2025-01-01', totalCost: 1250 },
  { id: 'q2', subject: 'Rasatura soggiorno', quoteNumber: '2025/01-43', date: '2025-01-05', totalCost: 480 },
] } as unknown as Client;
const settings = { ...DEFAULT_SETTINGS, name: 'Bottega di prova', email: 'fixture@example.invalid', address: 'Via di prova 2', city: 'Torino 10100',
  vat: '00000000000', cf: 'DEMO0000000', phone: '+39 000 0000000' };
const quote: Quote = {
  id: 'fx-quote', quoteNumber: '42', type: QuoteType.GENERICA, date: '18/12/2026', subject: long ? longSubject : 'Restauro pareti e porte',
  rooms: [], totalCost: 125, discount: 0, customModules: [], pdfLanguage: 'it',
  workItems: [
    { id: 'w1', name: long ? 'Rasatura e carteggiatura accurata di tutte le pareti con stucco fine e doppia mano di fondo' : 'Rasatura parete', title: 'Soggiorno', qty: 5, price: 25, billing: 'per_sqm' },
  ],
};
const others = ['Luca Bianchi', 'Condominio Aurora', 'Sara Verdi'].map((name, i) => ({
  info: { ...info, id: `fx-client-${i}`, name, phone: '', email: '', createdAt: `2024-0${i + 1}-01` }, quotes: [],
})) as unknown as Client[];
const noop = () => {};
// &error: creation fails, so the dialog shows its inline failure with the typed data kept.
const createQuote = async () => { if (params.has('error')) throw new Error('fixture'); };
// &role=member: the same person inside someone else's impresa, as a Collaboratore.
if (params.get('role') === 'member') localStorage.setItem('myllo:workspaces:fixture-user', JSON.stringify({ active: 'ws_other', memberships: [{ workspaceId: 'ws_other', role: 'member' }], lost: [] }));
// Fake session: no auth client, network or IndexedDB in the visual fixture.
const session = { session: { session: { id: 'fixture-session', userId: 'fixture-user' }, user: { id: 'fixture-user' } }, isLoading: false, userId: 'fixture-user', refreshSession: async () => false, signOut: async () => { if (params.get('signout') === 'fail') throw new Error('fixture'); }, sessionError: false, workspaceId: params.get('workspace'), lostWorkspaceId: null };
const savedRoom = async () => ({ ok: true as const, syncPending: false });
const savedSettings = async () => ({ kind: 'saved' as const, settings, sync: 'scheduled' as const });

/** ?view=settings (index) or &page=azienda… Local-only fixture: exercise the actual settings command with delayed/failed synthetic commits. */
function SettingsFixture() {
  const [stored, setStored] = useState(settings);
  const attempts = useRef(0);
  const [page, setPage] = useState(() => (params.get('page') ?? undefined) as SettingsPageId | undefined);
  return <main className="workspace-main"><SettingsScreen theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'}
    setTheme={noop} page={page} backLabel={page ? 'Impostazioni' : null} onBack={() => setPage(undefined)} onOpen={route => { if (route.name === 'settings') setPage(route.page); }} settings={stored} onSaveSettings={async command => {
      const firstAttempt = ++attempts.current === 1;
      const outcome = await executeSettingsCommand({
        userId: 'fixture-user',
        online: params.get('save') !== 'offline',
        stage: async () => {
          if (params.get('save') === 'quota') {
            await new Promise(resolve => setTimeout(resolve, 900));
            if (firstAttempt) throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
          }
        },
        scheduleSync: noop,
      }, stored, command);
      if (outcome.kind === 'saved') setStored(outcome.settings as typeof settings);
      return outcome;
    }} /></main>;
}

/** ?view=pdf-style: «Aspetto del PDF» with the real settings command; the saved style is in the output. */
function PdfStyleFixture() {
  const [stored, setStored] = useState(settings);
  return <main className="workspace-main"><output className="sr-only" data-testid="stored">{JSON.stringify(stored.pdfStyle ?? null)}</output>
    <SettingsFrame current="aspetto-pdf" settings={stored} onOpen={noop}><PdfStyleScreen settings={stored} onBack={noop} onOpenCompany={noop} onSaveSettings={async command => {
      const outcome = await executeSettingsCommand({ userId: 'fixture-user', online: true, stage: async () => { if (params.has('error')) throw new Error('fixture'); }, scheduleSync: noop }, stored, command);
      if (outcome.kind === 'saved') setStored(outcome.settings as typeof settings);
      return outcome;
    }} /></SettingsFrame></main>;
}

/** ?view=modules: «Testi pronti»; every change is saved as it is made. &error: the first save fails. &empty: no texts. */
function ModulesFixture() {
  const [stored, setStored] = useState({ ...settings, savedModules: params.has('empty') ? [] : [
    { id: 'm1', title: long ? longSubject : 'Condizioni di pagamento', content: 'Pagamento a 30 giorni.' },
    { id: 'm2', title: 'Preparazione delle superfici', content: 'Stuccatura e carteggiatura.' },
    { id: 'm3', title: 'Garanzia', content: 'Due anni sui lavori eseguiti.' },
  ] });
  const failures = useRef(params.has('error') ? 1 : 0);
  return <main className="workspace-main"><output className="sr-only" data-testid="stored">{JSON.stringify(stored.savedModules.map(module => module.title))}</output>
    <SettingsFrame current="moduli" settings={stored} onOpen={noop}><ModulesSettings settings={stored} onBack={noop} onSaveSettings={async command => {
      const outcome = await executeSettingsCommand({ userId: 'fixture-user', online: true, stage: async () => {
        await new Promise(resolve => setTimeout(resolve, 60));
        if (failures.current-- > 0) throw new Error('fixture');
      }, scheduleSync: noop }, stored, command);
      if (outcome.kind === 'saved') setStored(outcome.settings as typeof stored);
      return outcome;
    }} /></SettingsFrame></main>;
}

/** ?view=settings-router#/impostazioni/<page>: Settings inside the workspace router and its leave dialog (functional specs only). */
function SettingsRouter() {
  const router = useWorkspaceRouter();
  const { route, navigate, back } = router;
  const screen = route.name === 'settings'
    ? <SettingsScreen page={route.page} theme="light" setTheme={noop} backLabel={route.page ? destinationLabel(backTarget(route, router.entry)!.route) : null}
      onBack={() => back()} onOpen={navigate} settings={settings} onSaveSettings={savedSettings} />
    : route.name === 'modules'
      ? <div><button type="button" onClick={() => back({ force: true })}>Torna alle impostazioni</button><h1>Testi pronti</h1></div>
      : <h1>Schermata {route.name}</h1>;
  return <AppLayout section={router.section} onNavigate={section => navigate(sectionRoot[section])}>
    <main id="workspace-main" tabIndex={-1} className="workspace-main">{screen}</main>
    <ConfirmationModal isOpen={!!router.pending} title="Uscire senza salvare?" message="Le modifiche non salvate in questa schermata andranno perse."
      confirmLabel="Esci senza salvare" isDanger onConfirm={() => router.pending?.confirm()} onCancel={() => router.pending?.cancel()} />
  </AppLayout>;
}

/** ?view=client: the client sheet inside the workspace header; &empty has no quotes. */
function ClientFixture() {
  const sheet = params.has('empty') ? { ...client, info: { ...info, phone: '', email: '', address: '', zip: '', province: '' }, quotes: [] } : client;
  return <AppLayout section="clients" onNavigate={noop}><main id="workspace-main" tabIndex={-1} className="workspace-main">
    <ClientDetails client={sheet} onBack={noop} onEditClient={noop} onCreateQuote={noop} onOpenQuote={noop} onDeleteQuote={noop} />
  </main></AppLayout>;
}

/** ?view=room&late=1: the user's price list arrives when «__catalogArrives» is called, after the form opened. */
function LateRoom() {
  const [catalog, setCatalog] = useState<RowCatalog | null>(null);
  (window as unknown as { __catalogArrives: () => void }).__catalogArrives = () => {
    const own = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, name: `Voce ${i + 1}`, billing: 'fixed' as const, priceCents: 1000 }));
    setCatalog({ entries: own, search: () => [], paints: [{ name: 'Lavabile', price: 7 }], paintDefault: { type: 'Lavabile', price: 7 },
      pick: () => null, pickExtra: () => null, saveState: () => null, save: noop });
  };
  return <main className="workspace-main"><RoomForm onSave={savedRoom} onCancel={noop} quoteId="fx-quote" catalog={catalog} /></main>;
}

function Screen() {
  if (view === 'client') return <ClientFixture />;
  switch (view) {
    case 'settings-router': return <SettingsRouter />;
    case 'modules': return <ModulesFixture />;
    case 'pdf-style': return <PdfStyleFixture />;
    case 'login': return <Login />;
    case 'room': return params.has('late') ? <LateRoom /> : <main className="workspace-main"><RoomForm onSave={savedRoom} onCancel={noop} quoteId="fx-quote" /></main>;
    case 'quote': return <main className="workspace-main"><QuoteEditor selectedQuote={quote} selectedClientInfo={info} companySettings={settings}
      onBack={noop} onAddRoom={noop} onEditRoom={noop} onSaveRoom={() => true} onCancelRoom={noop} onUpdateQuote={async () => true} /></main>;
    case 'dialog': return <><main className="workspace-main"><Dashboard documents={false} setDocuments={noop} onOpenQuote={noop} filteredClients={[client, ...others]}
      clients={[client, ...others]} searchTerm="" setSearchTerm={noop} onCreateQuote={createQuote}
      sortOption="newest" setSortOption={noop} onCreateClient={noop} onOpenClient={noop} onDeleteClient={noop} /></main>
      <NewQuoteDialog open clients={[client, ...others]} onClose={noop} onCreate={createQuote} /></>;
    case 'settings': return <SettingsFixture />;
    case 'quotes': return <main className="workspace-main"><Dashboard documents setDocuments={noop} onOpenQuote={noop} filteredClients={[client, ...others]}
      clients={[client, ...others]} preferenceScope="fixture-user" onCreateQuote={createQuote} onDeleteQuote={noop} searchTerm="" setSearchTerm={noop}
      sortOption="newest" setSortOption={noop} onCreateClient={noop} onOpenClient={noop} onDeleteClient={noop} /></main>;
    default: return <main className="workspace-main"><Dashboard documents={false} setDocuments={noop} onOpenQuote={noop} filteredClients={[client]} clients={[client]}
      preferenceScope="fixture-user" onCreateQuote={createQuote} searchTerm="" setSearchTerm={noop}
      sortOption="newest" setSortOption={noop} onCreateClient={noop} onOpenClient={noop} onDeleteClient={noop} /></main>;
  }
}
createRoot(document.getElementById('root')!).render(<SessionContext.Provider value={session as any}><div className="studio workspace"><Screen /></div></SessionContext.Provider>);
