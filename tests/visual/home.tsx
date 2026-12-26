// Home + navigation fixture (#41/#42) with synthetic data only, no auth.
// /tests/visual/home.html?state=returning|empty|partial&theme=dark&dirty
// &last=q6: the last quote opened on this device (default q3).
// &tasks: tasks written in the notes of the clients.
// &todo=full|ahead|calm|invite («ahead» = full plus the days to come): «Da fare» and the three numbers (#64, #66) with synthetic states.
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CrmContext } from '../../src/contexts/CrmContext';
import { NotesContext } from '../../src/contexts/NotesContext';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import AppLayout from '../../src/components/AppLayout';
import { SessionContext } from '../../src/contexts/SessionContext';
import { Home } from '../../src/pages/Home';
import type { CommercialData } from '../../src/hooks/useCommercialData';
import type { CommercialRecord } from '../../src/domain/commercialStats';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { NotFound } from '../../src/pages/NotFound';
import { BackLink } from '../../src/components/BackLink';
import { NewQuoteDialog, type NewQuoteTarget } from '../../src/components/NewQuoteDialog';
import { ConfirmationModal } from '../../src/components/ConfirmationModal';
import { useWorkspaceRouter } from '../../src/navigation/useWorkspaceRouter';
import { backTarget, destinationLabel, documentTitle, isSectionRoot, sectionRoot, type Section } from '../../src/navigation/routes';
import { newNote } from '../../src/domain/clientNotes';
import { followUpIn } from '../../src/domain/followUp';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import type { SortOption } from '../../src/domain/clientSort';
import { writeWorkspaces } from '../../src/services/workspaceScope';
import { setUserScope } from '../../src/services/offline';
import { QuoteType, type Client, type ClientNote, type CompanySettings, type Quote } from '../../types';

const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const state = params.get('state') ?? 'returning';
// Fixed, synthetic "now" so screenshots are stable.
const NOW = new Date(2026, 11, 14, 9, 30);

const info = (id: string, name: string, city: string, phone: string, createdAt: string) =>
  ({ id, name, city, phone, email: '', address: '', zip: '', province: '', taxId: '', createdAt });
const quote = (id: string, subject: string, quoteNumber: string, date: string, totalCost: number, createdAt: string): Quote =>
  ({ id, subject, quoteNumber, date, totalCost, createdAt, type: QuoteType.INTERNI, rooms: [], discount: 0 });

const names = ['Anna Esempio', 'Bruno Campione', 'Carla Prova', 'Dario Fittizio', 'Elena Modello', 'Franco Demo', 'Giulia Saggio', 'Luca Bozza'];
function archive(): Client[] {
  const ahead = params.get('todo') === 'ahead' ? AHEAD : [];
  if (state === 'empty') return [];
  if (state === 'partial') return [{ info: info('c1', 'Anna Esempio', 'Torino', '+39 011 000 0001', '2026-12-01T09:00:00Z'), quotes: [] }];
  return names.map((name, i) => ({
    info: info(`c${i + 1}`, name, ['Torino', 'Moncalieri', 'Chieri', 'Rivoli'][i % 4], `+39 011 000 00${10 + i}`, `2026-0${(i % 9) + 1}-02T09:00:00Z`),
    quotes: (i < 6 ? [quote(`q${i + 1}`, ['Tinteggiatura appartamento', 'Facciata condominio', 'Ripristino soffitto bagno', 'Rasatura pareti soggiorno', 'Verniciatura ringhiere', 'Cartongesso camera'][i],
      `2026/${String(40 + i).padStart(3, '0')}`, `${String(12 - i).padStart(2, '0')}/12/2026`, [1840.5, 12650, 420, 2310.75, 980, 3150][i], `2026-12-${String(12 - i).padStart(2, '0')}T10:00:00Z`)] : []).concat(
      ahead.flatMap(([subject, client], at) => client === i ? [quote(`a${at + 1}`, subject, `2026/0${20 + at}`, '20/11/2026', 900, '2026-11-20T10:00:00Z')] : [])),
  }));
}

/** Follow-ups and expiries after today, on older quotes so the recent list stays the same. */
const AHEAD: [subject: string, client: number, followUpOn?: string, validUntil?: string][] = [
  ['Pittura scale', 4, '2026-12-15'], ['Cancellata cortile', 5, '2026-12-15'], ['Stucchi ingresso', 6, '2026-12-17', '2026-12-17'],
  ['Ufficio primo piano', 7, '2026-12-18'], ['Soffitto cantina', 1, undefined, '2026-12-21'], ['Persiane', 0, '2026-12-22'],
  ['Box auto', 2, '2026-12-29'], ['Terrazzo', 3, undefined, '2027-01-08'],
];

/** null = nothing to show (server without commercial states). */
function commercialFixture(): CommercialData | null {
  const asked = params.get('todo');
  if (!asked) return null;
  const mode = asked === 'ahead' ? 'full' : asked;
  const records: CommercialRecord[] = mode === 'full' ? [
    { quoteId: 'q1', status: 'sent', lastSentAt: '2026-12-07T10:00:00Z', followUpOn: '2026-12-12' },
    { quoteId: 'q2', status: 'sent', lastSentAt: '2026-12-10T10:00:00Z', followUpOn: '2026-12-14', totals: { net: 1265000, gross: 1391500 } },
    { quoteId: 'q3', status: 'sent', lastSentAt: '2026-11-20T10:00:00Z', validUntil: '2026-12-16' },
    { quoteId: 'q4', status: 'sent', lastSentAt: '2026-12-09T10:00:00Z' },
    { quoteId: 'q5', status: 'accepted', lastSentAt: '2026-12-01T10:00:00Z', statusChangedAt: '2026-12-05T10:00:00Z' },
  ] : mode === 'calm' ? [{ quoteId: 'q1', status: 'sent', lastSentAt: '2026-12-13T10:00:00Z' }] : [];
  if (asked === 'ahead') records.push(...AHEAD.map(([, , followUpOn, validUntil], at): CommercialRecord => ({ quoteId: `a${at + 1}`, status: 'sent', lastSentAt: '2026-11-20T10:00:00Z', followUpOn, validUntil })));
  return {
    records: new Map(records.map(r => [r.quoteId, r])),
    deliveries: mode === 'full' ? [{ id: 'd1', quote_id: 'q4', status: 'bounced', created_at: '2026-12-09T10:00:00Z' }] : [],
    followUpAvailable: true,
  };
}

const settings: CompanySettings = { ...DEFAULT_SETTINGS, name: state === 'returning' ? 'Bottega Esempio' : '' };
const session = { session: null, isLoading: false, userId: 'fixture-home', refreshSession: async () => true, signOut: async () => {}, sessionError: false, workspaceId: null, lostWorkspaceId: null, provisional: false };

function Placeholder({ title, back }: { title: string; back?: { label: string; go: () => void } }) {
  return <div className="registry">{back && <BackLink label={back.label} onClick={back.go} />}<h1 className="font-serif text-3xl">{title}</h1></div>;
}

function Fixture() {
  const router = useWorkspaceRouter();
  const { route, navigate, back } = router;
  const [clients, setClients] = useState(archive);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [hidden, setHidden] = useState(false);
  const [commercial, setCommercial] = useState(commercialFixture);
  const followUp = (quoteId: string, on: string | null, snoozed: boolean) => setCommercial(data => data && ({
    ...data, records: new Map(data.records).set(quoteId, { ...data.records.get(quoteId)!, followUpOn: on, followUpSnoozed: snoozed }),
  }));
  const [notes, setNotes] = useState<ClientNote[]>(() => params.has('tasks') ? [
    newNote({ kind: 'task', text: 'Chiavi dal portiere', dueOn: followUpIn(0, NOW), dueTime: '23:00' }, { id: 't1', clientId: clients[0].info.id, position: 1 }),
    newNote({ kind: 'task', text: 'Misurare il soffitto', dueOn: followUpIn(-1, NOW) }, { id: 't2', clientId: clients[0].info.id, position: 2 }),
    newNote({ kind: 'task', text: 'Campioni di colore' }, { id: 't3', clientId: clients[0].info.id, position: 3 }),
  ] : []);
  const notesSource = { notes, available: params.has('tasks'), canWrite: true, remove: () => {}, save: (note: ClientNote) => setNotes(list => [...list.filter(other => other.id !== note.id), note]) };
  const [dialog, setDialog] = useState(params.has('dialog'));
  const lookup = useMemo(() => ({
    ready: true,
    clientName: (id: string) => clients.find(c => c.info.id === id)?.info.name,
    quoteLabel: (id: string) => { const q = clients.flatMap(c => c.quotes).find(item => item.id === id); return q ? q.subject || 'Nuovo preventivo' : undefined; },
  }), [clients]);
  document.title = documentTitle(route, lookup);
  const target = backTarget(route, router.entry);
  const backLabel = target ? destinationLabel(target.route, lookup) : 'Home';
  const go = (section: Section) => section === router.section && isSectionRoot(route) ? window.scrollTo(0, 0) : navigate(sectionRoot[section]);
  const create = async (target: NewQuoteTarget, type: QuoteType, subject?: string) => {
    const id = target.kind === 'existing' ? target.clientId : target.id;
    const next = [...clients];
    if (target.kind === 'new') next.unshift({ info: info(id, target.name, '', '', new Date(NOW).toISOString()), quotes: [] });
    const q = { ...quote(`q${Date.now()}`, subject || '', '', '14/12/2026', 0, NOW.toISOString()), type };
    setClients(next.map(c => c.info.id === id ? { ...c, quotes: [q, ...c.quotes] } : c));
    setDialog(false);
    navigate({ name: 'quote', quoteId: q.id }, { force: true });
  };
  const client = route.name === 'client' ? clients.find(c => c.info.id === route.clientId) : undefined;
  const quoteEntry = route.name === 'quote' ? clients.flatMap(c => c.quotes).find(q => q.id === route.quoteId) : undefined;
  return <AppLayout section={router.section} onNavigate={go}>
    <main id="workspace-main" tabIndex={-1} className="workspace-main safe-main">
      {route.name === 'home' && <Home clients={clients} settings={settings} lastQuoteId={state === 'returning' ? params.get('last') ?? 'q3' : null} now={NOW}
        commercial={commercial} onFollowUp={followUp} notes={notesSource} team={[]} onOpenTasks={() => navigate({ name: 'tasks' })}
        onboardingHidden={hidden} onHideOnboarding={() => setHidden(true)}
        onNewQuote={() => setDialog(true)} onNewClient={() => navigate({ name: 'client-new' })}
        onOpenQuote={id => navigate({ name: 'quote', quoteId: id })}
        onOpenClient={id => navigate({ name: 'client', clientId: id })} onShowClients={() => navigate({ name: 'clients' })}
        onOpenProfile={() => navigate({ name: 'settings' })} onShowQuotes={() => navigate({ name: 'quotes' })} onOpenStats={() => navigate({ name: 'stats' })} />}
      {(route.name === 'clients' || route.name === 'quotes') && <Dashboard documents={route.name === 'quotes'} setDocuments={v => navigate({ name: v ? 'quotes' : 'clients' })}
        clients={clients} onCreateQuote={create}
        commercial={commercial} onFollowUp={followUp}
        onOpenQuote={id => navigate({ name: 'quote', quoteId: id })} filteredClients={clients} searchTerm={search} setSearchTerm={setSearch}
        sortOption={sort} setSortOption={setSort} onCreateClient={() => navigate({ name: 'client-new' })}
        onOpenClient={id => navigate({ name: 'client', clientId: id })} onDeleteClient={() => {}} />}
      {route.name === 'client' && (client
        ? <ClientDetails client={client} backLabel={backLabel} commercial={commercial} onFollowUp={followUp} onBack={() => back({ force: true })} onEditClient={() => {}} onCreateQuote={() => {}}
          onOpenQuote={id => navigate({ name: 'quote', quoteId: id })} onDeleteQuote={() => {}} />
        : <NotFound kind="client" onRecover={() => navigate({ name: 'clients' }, { replace: true, force: true })} />)}
      {route.name === 'quote' && (quoteEntry
        ? <div>
          <Placeholder title={quoteEntry.subject || 'Nuovo preventivo'} back={{ label: backLabel, go: () => back({ force: true }) }} />
          {params.has('dirty') && <DirtyField />}
        </div>
        : <NotFound kind="quote" onRecover={() => navigate({ name: 'quotes' }, { replace: true, force: true })} />)}
      {route.name === 'client-new' && <Placeholder title="Nuovo cliente" back={{ label: backLabel, go: () => back({ force: true }) }} />}
      {route.name === 'settings' && <Placeholder title="Impostazioni" />}
      {route.name === 'stats' && <Placeholder title="Andamento" />}
      {(route.name === 'not-found' || route.name === 'room' || route.name === 'client-edit' || route.name === 'modules') && <NotFound kind="page" onRecover={() => navigate({ name: 'home' }, { replace: true, force: true })} />}
    </main>
    <NewQuoteDialog open={dialog} clients={clients} onClose={() => setDialog(false)} onCreate={create} />
    <ConfirmationModal isOpen={!!router.pending} title="Uscire senza salvare?" message="Le modifiche non salvate in questa schermata andranno perse."
      confirmLabel="Esci senza salvare" isDanger onConfirm={() => router.pending?.confirm()} onCancel={() => router.pending?.cancel()} />
  </AppLayout>;
}

/** A field that registers beforeunload while edited, like the real forms. */
function DirtyField() {
  const [value, setValue] = useState('');
  if (typeof window !== 'undefined') {
    const w = window as unknown as { __dirtyGuard?: (e: Event) => void };
    if (w.__dirtyGuard) window.removeEventListener('beforeunload', w.__dirtyGuard);
    w.__dirtyGuard = (event: Event) => { if (value) event.preventDefault(); };
    window.addEventListener('beforeunload', w.__dirtyGuard);
  }
  return <label className="ui-field" style={{ marginTop: 24 }}><span className="ui-field__label">Nota di prova</span>
    <input className="ui-input" value={value} onChange={event => setValue(event.target.value)} /></label>;
}

// ?member: working in someone else's impresa as collaboratore.
if (params.has('member')) {
  writeWorkspaces(session.userId, { active: 'impresa', memberships: [{ workspaceId: 'impresa', role: 'member', name: 'Impresa' }], lost: [] } as never);
}
// The header's sync strip reads this account's (empty, synthetic) local queue.
void setUserScope(session.userId);
createRoot(document.getElementById('root')!).render(<CrmContext.Provider value={!params.has('crmoff')}><SessionContext.Provider value={session}><NotesContext.Provider value={!params.has('notesoff')}><Fixture /></NotesContext.Provider></SessionContext.Provider></CrmContext.Provider>);
