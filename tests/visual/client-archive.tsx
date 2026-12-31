import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CrmContext } from '../../src/contexts/CrmContext';
import { NotesContext } from '../../src/contexts/NotesContext';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { readSort, persistSort, sortClients, type SortOption } from '../../src/domain/clientSort';
import { customerMatches } from '../../src/domain/customer';
import { matchKey, quoteKey } from '../../src/domain/quote';
import { inlineClientInfo } from '../../src/domain/quoteArchive';
import { romeDate } from '../../src/domain/quoteLifecycle';
import { ACTION_TARGET, type StatusAction } from '../../src/domain/quoteLifecycle';
import type { CommercialRecord } from '../../src/domain/commercialStats';
import type { CommercialData } from '../../src/hooks/useCommercialData';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import '../../src/styles/settings.css';
import { QuoteType, type Client, type ClientNote, type Quote } from '../../types';
import type { TeamMember } from '../../src/hooks/useTeam';
import { newNote } from '../../src/domain/clientNotes';
import { NotificationsPanel } from '../../src/components/NotificationsPanel';
import { TasksScreen } from '../../src/pages/TasksScreen';
import type { PushState } from '../../src/services/pushDevice';
import { followUpIn } from '../../src/domain/followUp';

// Synthetic data only (no real customers). Query: ?view=quotes|sheet|empty|quotes-empty, ?theme=dark.
// ?crm adds synthetic commercial states (without it the screens behave as on a server without them);
// ?crmoff hides them as «Stati e richiami» in Impostazioni does;
// ?notesoff hides notes and tasks as «Note e attività» does;
// ?demo&view=tasks: every task; ?push=on|off|blocked|…: «Notifiche» of the settings.
// ?sheet=<id> opens that client; ?demo is a realistic invented archive, with states.
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.classList.add('dark');

const long = 'Costruzioni_Edili_Internazionali_Fratelli_Montefiascone_Santangelo_e_Associati_Societa_a_Responsabilita_Limitata';
const today = new Date();
const daysAgo = (n: number) => { const d = new Date(today); d.setDate(d.getDate() - n); return d.toLocaleDateString('it-IT'); };
const quote = (id: string, subject: string, type: QuoteType, totalCost: number, age: number, quoteNumber?: string): Quote =>
  ({ id, subject, type, totalCost, date: daysAgo(age), quoteNumber, rooms: [], discount: 0 }) as Quote;
const mk = (id: string, name: string, createdAt: string, extra: Partial<Client['info']> = {}, quotes: Quote[] = []) =>
  ({ info: { id, name, city: 'Torino', phone: '', email: '', address: '', zip: '', province: '', taxId: '', createdAt, ...extra }, quotes }) as unknown as Client;

const contact = (phone: string, email = '', address = '', city = 'Torino') => ({ phone, email, address, city, zip: address ? '10100' : '', province: address ? 'TO' : '' });
const demo = (): Client[] => [
  mk('d1', 'Anna Esempio', '2026-06-05', contact('+39 011 000 0001', 'anna@example.com', 'Via Prova 12'), [quote('d1a', 'Tinteggiatura appartamento', QuoteType.INTERNI, 1840.5, 9, '2026/12-12'), quote('d1b', 'Rasatura corridoio', QuoteType.INTERNI, 620, 200, '2026/06-3')]),
  mk('d2', 'Condominio Le Betulle', '2026-05-20', contact('+39 011 000 0002', 'betulle@example.com', 'Corso Finto 40', 'Moncalieri'), [quote('d2a', 'Facciata e balconi', QuoteType.ESTERNI, 12650, 12, '2026/12-9')]),
  mk('d3', 'Bruno Campione', '2026-05-10', contact('+39 011 000 0003', '', '', 'Rivoli'), [quote('d3a', 'Ripristino soffitto bagno', QuoteType.INTERNI, 420, 1, '2026/12-15')]),
  mk('d4', 'Elena Modello', '2026-04-05', contact('', 'elena@example.com', 'Via Prova 3', 'Chieri'), [quote('d4a', 'Verniciatura ringhiere', QuoteType.GENERICA, 980, 40, '2026/11-3')]),
  mk('d5', 'Studio Fittizio', '2026-03-01', contact('+39 011 000 0005'), [quote('d5a', 'Uffici piano terra', QuoteType.INTERNI, 3400, 60, '2026/10-8')]),
  mk('d6', 'Carla Prova', '2026-02-15', contact('+39 011 000 0006')),
];

const seed: Client[] = params.has('demo') ? demo() : params.get('view') === 'empty' ? [] : [
  mk('a', long, '2025-01-01', { city: 'Montefiascone' }, params.get('view') === 'quotes-empty' ? [] : [quote('q1', 'Ristrutturazione uffici piano terra e vano scala condominiale', QuoteType.INTERNI, 18450.5, 3, '2026/12-14')]),
  mk('b', 'Zeta', '2025-02-01', {}, params.get('view') === 'quotes-empty' ? [] : [quote('q2', 'Facciata e balconi', QuoteType.ESTERNI, 7320, 12, '2026/12-9'), quote('q3', '', QuoteType.GENERICA, 640, 140, '2026/07-2')]),
  mk('c', 'Álvaro', '2025-03-01', { city: 'Asti', phone: '+39 0141 000 000', email: 'alvaro@example.com', address: 'Via Esempio 1', zip: '14100', province: 'AT', taxId: 'IT00000000000' },
    params.get('view') === 'quotes-empty' ? [] : [quote('q4', 'Tinteggiatura appartamento 70 m²', QuoteType.INTERNI, 2380, 1, '2026/12-15'), quote('q5', 'Ringhiera e cancello', QuoteType.GENERICA, 910, 45, '2026/11-3')]),
];

// ?many=N appends N synthetic clients (oldest first-created last), the very last one named "Ultimo Nascosto".
const many = Math.min(2000, Number(params.get('many')) || 0);
for (let i = 0; i < many; i++) seed.push(mk(`m${i}`, i === many - 1 ? 'Ultimo Nascosto' : `Prova Sintetica ${i}`, new Date(Date.UTC(2024, 0, 1) - i * 86400000).toISOString()));

// ?stock=N appends N synthetic quotes to one client, older than the others.
const stock = Math.min(2000, Number(params.get('stock')) || 0);
if (stock) seed[1]?.quotes.push(...Array.from({ length: stock }, (_, i) => quote(`s${i}`, `Lavoro sintetico ${i}`, QuoteType.INTERNI, 100, 200 + i)));

const isoAgo = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString();
const crm = (): CommercialData | null => params.has('crm') || params.has('demo') ? {
  records: new Map<string, CommercialRecord>(([
    { quoteId: 'q1', status: 'sent', lastSentAt: isoAgo(5), followUpOn: romeDate() },
    { quoteId: 'q2', status: 'sent', lastSentAt: isoAgo(12) },
    { quoteId: 'q5', status: 'accepted', lastSentAt: isoAgo(40), statusChangedAt: isoAgo(30) },
    { quoteId: 'd1a', status: 'sent', lastSentAt: isoAgo(8), followUpOn: romeDate() },
    { quoteId: 'd1b', status: 'accepted', lastSentAt: isoAgo(195), statusChangedAt: isoAgo(190) },
    { quoteId: 'd2a', status: 'sent', lastSentAt: isoAgo(12) },
    { quoteId: 'd4a', status: 'accepted', lastSentAt: isoAgo(38), statusChangedAt: isoAgo(30) },
    { quoteId: 'd5a', status: 'rejected', lastSentAt: isoAgo(58), statusChangedAt: isoAgo(50), rejectReason: 'price' },
  ] as CommercialRecord[]).map(record => [record.quoteId, record])),
  deliveries: [], followUpAvailable: true, followUpAssignable: true,
} : null;

// Notes kept in memory: the real path (device copy and queue) is in mount.tsx?notes=1.
const demoNotes = (): ClientNote[] => params.get('notes') === 'empty' ? [] : [
  ...[
    { kind: 'text', text: 'Conosciuta tramite il condominio. Preferisce essere chiamata dopo le 18, il figlio Luca studia a casa la mattina.', runs: [
      { text: 'Conosciuta tramite il condominio. Preferisce essere chiamata ' }, { text: 'dopo le 18', marks: ['bold'] }, { text: ', il figlio Luca studia a casa la mattina.' }] },
    { kind: 'heading', text: 'Sopralluogo' },
    { kind: 'bullet', text: 'Salotto bianco caldo, camera grigio perla' },
    { kind: 'bullet', text: 'Il gatto non deve uscire: porta sempre chiusa' },
    { kind: 'heading', text: 'Da fare' },
    { kind: 'task', text: 'Misurare il soffitto del bagno', dueOn: followUpIn(-2) },
    { kind: 'task', text: 'Chiavi dal portiere, chiedere di Mario', dueOn: followUpIn(1), dueTime: '15:00', assignee: 'u2' },
    { kind: 'task', text: 'Portare i campioni di colore' },
    { kind: 'task', text: 'Mandare foto del corridoio', doneAt: '2026-12-20T10:00:00.000Z' },
    { kind: 'callout', text: 'Citofono rotto: chiamare al telefono quando si arriva' },
  ].map((line, index) => newNote(line as Parameters<typeof newNote>[0], { id: `n${index + 1}`, clientId: 'd1', position: (index + 1) * 1024 })),
  // ?pages: a task written in a quote, one in a cantiere, and one in a quote that is in the trash.
  ...(params.has('pages') ? [
    newNote({ kind: 'task', text: 'Aggiungere lo stucco al preventivo' }, { id: 'p1', clientId: 'd1', quoteId: 'd1a', position: 1024 }),
    newNote({ kind: 'task', text: 'Coprire il parquet', dueOn: followUpIn(1) }, { id: 'p2', clientId: 'd1', siteId: 's1', position: 1024 }),
    newNote({ kind: 'task', text: 'Attività nel cestino' }, { id: 'p3', clientId: 'd1', quoteId: 'gone', position: 1024 }),
  ] : []),
  newNote({ kind: 'task', text: 'Ordinare 20 litri di pittura lavabile', dueOn: followUpIn(0), dueTime: '23:59' }, { id: 'm1', clientId: 'd2', position: 1024 }),
  newNote({ kind: 'task', text: 'Richiedere le misure del cancello', dueOn: followUpIn(5), assignee: 'u1' }, { id: 'm2', clientId: 'd3', position: 1024 }),
];

const demoTeam: TeamMember[] = params.has('solo') ? [] : [{ userId: 'u1', name: 'Gabriele', isMe: true }, { userId: 'u2', name: 'Marco Prova', isMe: false }, { userId: 'u3', name: 'Sara Prova', isMe: false }];

function Fixture() {
  const [sheet, setSheet] = useState<string | null>(params.get('sheet') ?? (params.get('view') === 'sheet' ? 'c' : null));
  const [notes, setNotes] = useState(demoNotes);
  const notesSource = params.has('demo') ? {
    notes, available: true, canWrite: true,
    save: (note: ClientNote) => setNotes(list => [...list.filter(other => other.id !== note.id), note]),
    remove: (note: ClientNote) => setNotes(list => list.filter(other => other.id !== note.id)),
  } : undefined;
  const [commercial, setCommercial] = useState(crm);
  const patch = (quoteId: string, change: Partial<CommercialRecord>) => setCommercial(data => data && ({
    ...data, records: new Map(data.records).set(quoteId, { quoteId, status: 'draft', ...data.records.get(quoteId), ...change }),
  }));
  const commerce = {
    commercial,
    onFollowUp: (quoteId: string, on: string | null, _snoozed: boolean, assignee?: string | null) => { patch(quoteId, { followUpOn: on, ...(assignee === undefined ? {} : { followUpAssignee: assignee }) }); setCreated(`followup:${quoteId}:${on ? 'set' : 'done'}`); },
    onOutcome: (quoteId: string, outcome: StatusAction, reason?: string) => {
      patch(quoteId, { status: ACTION_TARGET[outcome], statusChangedAt: today.toISOString(), ...(outcome === 'send' ? {} : { followUpOn: null }) });
      setCreated(`outcome:${quoteId}:${outcome}:${reason ?? ''}`);
    },
  };
  const [clients, setClients] = useState(seed);
  const [sort, setSort] = useState<SortOption>(() => readSort('fixture'));
  const [deleted, setDeleted] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [documents, setDocuments] = useState(params.get('view')?.startsWith('quotes') ?? false);
  const [created, setCreated] = useState('');
  const live = clients.filter(x => !deleted.includes(x.info.id));
  // ?renamefails: the title cannot be saved.
  const rename = async (client: string, id: string, subject: string) => {
    if (params.has('renamefails')) return false;
    setClients(list => list.map(item => item.info.id === client ? { ...item, quotes: item.quotes.map(q => q.id === id ? { ...q, subject } : q) } : item));
    setCreated(`rename:${client}:${id}:${subject}`);
    return true;
  };
  const filtered = useMemo(() => sortClients(live.filter(({ info, quotes }) => customerMatches(info, search) || quotes.some(q => quoteKey(q).includes(matchKey(search)))), sort), [live, search, sort]);
  const current = live.find(c => c.info.id === sheet);
  // Nested as in the app: the page margins depend on it.
  return <div className="studio workspace"><main id="workspace-main" className="workspace-main">
    {params.has('push') ? <div className="settings-page"><div className="settings-content"><h1>Notifiche</h1><NotificationsPanel userId="u1" state={params.get('push') as PushState} /></div></div>
      : params.get('view') === 'tasks' && !current ? <TasksScreen clients={live} notes={notesSource} team={demoTeam} backLabel="Home" onBack={() => {}} onOpenTask={task => { if (task.quoteId || task.siteId) setCreated(`open:${task.quoteId ?? task.siteId}`); else setSheet(task.clientId); }} />
      : current ? <ClientDetails {...commerce} notes={notesSource} team={params.has('demo') ? demoTeam : undefined} client={current} onBack={() => setSheet(null)} backLabel={documents ? 'Preventivi' : 'Clienti'} companyName={params.has('demo') ? 'Imbianchino Prova' : undefined} onEditClient={() => {}}
      onCreateQuote={(type, subject) => setCreated(`${current.info.id}:${type}:${subject ?? ''}`)} onOpenQuote={id => setCreated('open:' + id)} onDeleteQuote={id => setCreated('delete:' + id)} onRenameQuote={(id, subject) => rename(current.info.id, id, subject)} onOpenSite={id => setCreated('site:' + id)}
      onDeleteClient={() => { setDeleted(d => [...d, current.info.id]); setSheet(null); }} />
      : <Dashboard {...commerce} notes={notesSource} team={params.has('demo') ? demoTeam : undefined} companyName={params.has('demo') ? 'Imbianchino Prova' : undefined} documents={documents} setDocuments={setDocuments} onOpenQuote={(id, client) => setCreated(`open:${id}:${client}`)}
        clients={live} filteredClients={filtered} preferenceScope="fixture"
        searchTerm={search} setSearchTerm={setSearch} sortOption={sort} setSortOption={v => { setSort(v); persistSort('fixture', v); }}
        onCreateClient={() => setCreated('new-client')} onImportClients={() => setCreated('import')} onOpenClient={id => setSheet(id)} onDeleteClient={id => setDeleted(d => [...d, id])}
        onUpdateClient={info => setClients(list => list.map(item => item.info.id === info.id ? { ...item, info } : item))}
        onDeleteQuote={(client, id) => setCreated(`delete:${client}:${id}`)}
        onDuplicateQuote={(client, source) => setCreated(`duplicate:${client}:${source.id}`)}
        onEditClient={id => setCreated(`edit:${id}`)} onNewClientForQuote={() => setCreated('new-client-for-quote')} onRenameQuote={rename}
        onCreateQuote={(target, type, subject) => {
          if (target.kind === 'new') setClients(list => [{ info: inlineClientInfo(target.id, target.name, target.phone), quotes: [] } as unknown as Client, ...list]);
          setCreated(`${target.kind === 'new' ? 'new:' + target.name + (target.phone ? ' tel ' + target.phone : '') : target.clientId}:${type}:${subject ?? ''}`);
        }} />}
    {!params.has('shot') && <p><button type="button" className="myllo-button myllo-button--ghost" onClick={() => { setSheet(null); setDocuments(!documents); }}>Clienti / Preventivi</button></p>}
    <p data-testid="deleted" className="sr-only">{deleted.join(',')}</p>
    <p data-testid="created" className="sr-only">{created}</p><output data-testid="stored-notes" data-notes={JSON.stringify(notes)} hidden />
  </main></div>;
}
createRoot(document.getElementById('root')!).render(<CrmContext.Provider value={!params.has('crmoff')}><NotesContext.Provider value={!params.has('notesoff')}><Fixture /></NotesContext.Provider></CrmContext.Provider>);
