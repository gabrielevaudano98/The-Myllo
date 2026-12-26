// 0.0.4 features back in scope, with synthetic data and no network (#62 C2, #61 C4, #66 C2, #54 C2).
// ?view=sites (&site=s1, &notes) | photos | stats (&member=1, &empty=1) | starters ; &theme=dark
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import { SessionContext } from '../../src/contexts/SessionContext';
import { WorkSitesScreen, type WorkSitesStore } from '../../src/pages/WorkSitesScreen';
import { QuotePhotosScreen } from '../../src/pages/QuotePhotosScreen';
import { AndamentoScreen } from '../../src/pages/AndamentoScreen';
import { TemplateManager } from '../../src/components/TemplateManager';
import { newNote } from '../../src/domain/clientNotes';
import type { CommercialRecord } from '../../src/domain/commercialStats';
import { QuoteType, type Cantiere, type Client, type ClientNote, type Quote, type QuoteTemplate } from '../../types';

const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const view = params.get('view') ?? 'sites';
const session = { session: null, isLoading: false, userId: 'fixture-sites', refreshSession: async () => true, signOut: async () => {}, sessionError: false, workspaceId: null, lostWorkspaceId: null, provisional: false };
const NOW = new Date('2026-12-22T09:00:00Z');
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const photoQuote: Quote = {
  id: 'q1', subject: 'Tinteggiatura appartamento', quoteNumber: '12', date: '01/12/2026', type: QuoteType.INTERNI, discount: 0, totalCost: 1200,
  workSite: { address: 'Via del Mare 2', city: 'Genova' },
  rooms: [{
    id: 'r1', name: 'Cucina', surfaceType: 'TUTTO' as never, priceMode: 'unified', paintType: 'x', paintCostPerSqm: 10,
    dimensions: { length: 3, width: 3, height: 2.7 }, areaWalls: 0, areaCeiling: 0, totalArea: 0, extras: [], roomTotalCost: 0,
    referencePhotos: [
      { id: 'p1', name: 'parete-prima.jpg', dataUrl: PIXEL, caption: 'Parete con muffa' },
      { id: 'p2', name: 'parete-dopo.jpg', dataUrl: PIXEL, caption: 'Parete finita' },
    ],
  }],
};
const client: Client = {
  info: { id: 'c1', name: 'Anna Esempio', address: 'Via Roma 1', city: 'Torino', zip: '10100', province: 'TO', taxId: '', email: '', phone: '', createdAt: '2026-12-01T09:00:00Z' },
  quotes: [photoQuote, { id: 'q2', subject: 'Facciata', quoteNumber: '13', date: '05/12/2026', type: QuoteType.ESTERNI, rooms: [], discount: 0, totalCost: 5400 }],
};

function Sites() {
  const [sites, setSites] = useState<Cantiere[]>([
    { id: 's1', clientId: 'c1', name: '', address: 'Via del Mare 2', city: 'Genova', status: 'active', createdAt: '', updatedAt: '' },
  ]);
  const [siteId, setSiteId] = useState<string | undefined>(params.get('site') ?? undefined);
  const [opened, setOpened] = useState('');
  const [notes, setNotes] = useState<ClientNote[]>(() => [
    newNote({ kind: 'text', text: 'Terzo piano senza ascensore' }, { id: 'n1', clientId: 'c1', siteId: 's1', position: 1024 }),
    newNote({ kind: 'text', text: 'Nota del cliente' }, { id: 'n2', clientId: 'c1', position: 1024 }),
  ]);
  const store: WorkSitesStore = {
    sites, state: 'ready', fresh: true, available: true, canWrite: true,
    save: async (site: Cantiere) => setSites(list => [...list.filter(s => s.id !== site.id), site]),
    remove: async (site: Cantiere) => setSites(list => list.filter(s => s.id !== site.id)),
  };
  return <>
    <WorkSitesScreen client={client} siteId={siteId} backLabel={siteId ? 'Cantieri' : 'Anna Esempio'} store={store} team={[]}
      notes={params.has('notes') ? { notes, available: true, canWrite: true, remove: note => setNotes(list => list.filter(other => other.id !== note.id)), save: note => setNotes(list => [...list.filter(other => other.id !== note.id), note]) } : undefined}
      onBack={() => setSiteId(undefined)} onOpenSite={site => setSiteId(site.id)}
      onOpenQuote={id => setOpened(`quote:${id}`)} onOpenPhotos={id => setOpened(`photos:${id}`)}
      onNewQuote={(site, type) => setOpened(`new:${site.id}:${type}`)} />
    <output data-testid="opened">{opened}</output>
  </>;
}

function Photos() {
  const [saved, setSaved] = useState<Quote | null>(null);
  return <>
    <QuotePhotosScreen quote={photoQuote} clientName="Anna Esempio" backLabel="Preventivo" onBack={() => {}}
      onUpdateQuote={async quote => { setSaved(quote); return true; }} />
    <output data-testid="saved">{saved ? JSON.stringify({ phases: saved.rooms[0].referencePhotos!.map(p => p.phase ?? '-'), pdf: !!saved.beforeAfterInPdf }) : ''}</output>
  </>;
}

function Stats() {
  const [opened, setOpened] = useState('');
  const record = (quoteId: string, status: CommercialRecord['status'], lastSentAt: string, extra: Partial<CommercialRecord> = {}): [string, CommercialRecord] =>
    [quoteId, { quoteId, status, lastSentAt, ...extra }];
  const data = params.has('empty') ? null : {
    records: new Map([record('q1', 'accepted', '2026-12-05T10:00:00Z'), record('q2', 'sent', '2026-12-12T10:00:00Z', { validUntil: '2027-01-11' })]),
    deliveries: [], followUpAvailable: true,
  };
  return <>
    <AndamentoScreen clients={[client]} backLabel="Home" onBack={() => {}} onOpenQuote={id => setOpened(id)}
      fixture={{ data, owner: !params.has('member'), now: NOW }} />
    <output data-testid="opened">{opened}</output>
  </>;
}

function Starters() {
  const [list, setList] = useState<QuoteTemplate[]>([]);
  return <TemplateManager templates={list} state="ready" fresh onRename={async () => {}} onRemove={async () => {}}
    onAddStarter={async template => setList(previous => [...previous, template])} />;
}

const views: Record<string, () => JSX.Element> = { sites: Sites, photos: Photos, stats: Stats, starters: Starters };
const View = views[view] ?? Sites;
createRoot(document.getElementById('root')!).render(<SessionContext.Provider value={session}><main className="workspace-main"><View /></main></SessionContext.Provider>);
