// 0.0.4 mount fixture (P3-A): the real QuoteEditor with a signed-in synthetic user, the outbox
// operations registered as in index.tsx and the device data seeded in IndexedDB. Every network
// call is aborted by the spec, so the flows run as on a phone without connection.
//   ?commerce=1  commercial snapshot present (migration 0005): status, revisions, reminder
//   ?catalog=1   «I miei prezzi» with three entries (0007 known to be applied)
//   ?painting=1  with catalog: also the user's own price for Tinteggiatura
//   ?rows=N      N work rows · ?forfettario=1 one optional row and the forfettario wording
//   ?link=1      with commerce: customer page on, profile complete, agreement accepted, private customer
//   ?nophone=1   client without telephone
//   ?interni=1   interior quote with one room and the room form · ?storage=1 photo storage known active
//   ?notesoff    «Note e attività» hidden in Impostazioni
//   ?crmoff      «Stati e richiami» hidden in Impostazioni
//   ?notes=1     notes about the client (0017 known to be applied), saved on the device
//   ?sites=1     two cantieri of the client (0016 known to be applied) · ?view=client the client sheet
//   ?demo=interni|esterni|altri|vuoto  realistic invented quote · ?shell the app around it · ?theme=dark
//   ?esterni=1   exterior quote with the measured surface and ?rows=N work rows
import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import '../../src/services/outbox/revisionOps';
import '../../src/services/outbox/catalogOps';
import '../../src/services/outbox/followUpOps';
import '../../src/services/outbox/shareOps';
import { CrmContext } from '../../src/contexts/CrmContext';
import { NotesContext } from '../../src/contexts/NotesContext';
import { QuoteEditor } from '../../src/pages/QuoteEditor';
import { NewQuoteDialog, type NewQuoteTarget } from '../../src/components/NewQuoteDialog';
import { copyTitle } from '../../src/domain/templates';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { SITE_KIND } from '../../src/services/outbox/workSiteOps';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { SessionContext } from '../../src/contexts/SessionContext';
import { cacheEntities } from '../../src/services/localStore';
import { setUserScope } from '../../src/services/offline';
import { CATALOG_KIND } from '../../src/services/outbox/catalogOps';
import { setPreference } from '../../src/services/preferences';
import { buildItem } from '../../src/domain/catalog';
import { AGREEMENT_VERSION } from '../../src/domain/clientLinkRules';
import AppLayout from '../../src/components/AppLayout';
import { priced } from '../../src/domain/quote';
import { QuoteType, SurfaceType, type CalculatedRoom, type ClientInfo, type Quote, type WorkItem } from '../../types';
import '../../src/index.css';
import '../../src/styles/workspace.css';

const params = new URLSearchParams(location.search);
const USER = 'fixture-user';
const client: ClientInfo = {
  id: 'mount-client', name: 'Famiglia Rossi', address: 'Via Po 3', city: 'Torino', province: 'TO', zip: '10100',
  taxId: '', email: 'rossi@example.com', phone: params.has('nophone') ? '' : '+39 333 000 0000', createdAt: '2026-01-01', pdfLanguage: 'it',
};
const OTHER: ClientInfo = { ...client, id: 'other-client', name: 'Condominio Aurora', address: 'Corso Francia 10', phone: '+39 011 000 0000', email: '' };
const settings = { ...DEFAULT_SETTINGS, name: 'Imbianchino Bianchi', email: 'bianchi@example.com', address: 'Via Roma 1', city: 'Torino', ...(params.has('link') ? { vat: '01234567890' } : {}) };

function rows(): WorkItem[] {
  const count = Number(params.get('rows') ?? 1);
  const list: WorkItem[] = Array.from({ length: count }, (_, i) => ({ id: `w${i + 1}`, name: `Tinteggiatura vano ${i + 1}`, qty: 10, price: 10, billing: 'per_sqm' }));
  if (params.has('forfettario')) list.push({ id: 'opt', name: 'Smalto ringhiera', qty: 1, price: 150, billing: 'fixed', optional: true });
  return list;
}
const room: CalculatedRoom = {
  id: 'r1', name: 'Cucina', surfaceType: 'all' as CalculatedRoom['surfaceType'], priceMode: 'unified', paintType: '', paintCostPerSqm: 0,
  dimensions: { length: 4, width: 3, height: 2.7 }, areaWalls: 37.8, areaCeiling: 12, totalArea: 49.8, roomTotalCost: 100,
  extras: [{ id: 'e1', name: 'Protezione', kind: 'custom', price: 100, type: 'fixed', quantity: 1 }],
};

// Realistic invented quotes for looking at the screens: long and short names, notes, texts, an optional row.
const surface = (length: number, width: number, height: number) => ({ dimensions: { length, width, height }, areaWalls: Math.round(2 * (length + width) * height * 100) / 100, areaCeiling: length * width });
const demoRoom = (id: string, name: string, size: [number, number, number], extras: CalculatedRoom['extras'], extra: Partial<CalculatedRoom> = {}): CalculatedRoom => {
  const { dimensions, areaWalls, areaCeiling } = surface(...size);
  return { id, name, surfaceType: SurfaceType.ALL, priceMode: 'unified', paintType: '', paintCostPerSqm: 0, dimensions, areaWalls, areaCeiling,
    totalArea: Math.round((areaWalls + areaCeiling) * 100) / 100, roomTotalCost: 0, extras, ...extra };
};
const paint = (id: string, price = 9): CalculatedRoom['extras'][number] => ({ id, name: 'Tinteggiatura', kind: 'custom', type: 'per_sqm', price } as CalculatedRoom['extras'][number]);
const fixed = (id: string, name: string, price: number, quantity = 1): CalculatedRoom['extras'][number] => ({ id, name, kind: 'custom', type: 'fixed', price, quantity } as CalculatedRoom['extras'][number]);
const demoTexts = [
  { id: 't1', templateId: 'cond', title: 'Condizioni di pagamento', content: '<p>Acconto alla conferma, saldo a fine lavori con bonifico.</p>' },
  { id: 't2', templateId: 'prep', title: 'Preparazione delle superfici', content: '<p>Protezione di pavimenti e arredi, stuccatura di fori e crepe, carteggiatura.</p>' },
] as unknown as Quote['customModules'];
const demos: Record<string, Partial<Quote>> = {
  interni: { subject: 'Tinteggiatura appartamento', type: QuoteType.INTERNI, workItems: undefined, customModules: demoTexts, notes: 'Lavori in circa 6 giorni.',
    rooms: [
      demoRoom('d1', 'Soggiorno', [5.2, 4.1, 2.8], [paint('p1'), fixed('f1', 'Stuccatura crepe', 120)], { internalNotes: 'Parete divano in verde salvia' }),
      demoRoom('d2', 'Camera matrimoniale', [4.2, 3.8, 2.8], [paint('p2')]),
      demoRoom('d3', 'Bagno', [2.6, 1.9, 2.8], [paint('p3', 12), fixed('f3', 'Trattamento antimuffa', 90)]),
      demoRoom('d4', 'Corridoio', [6, 1.2, 2.8], [paint('p4')]),
    ], pricing: { vat: { mode: 'rate', ratePct: 10 }, validityDays: 30, payment: { depositPct: 30 } } },
  esterni: { subject: 'Facciata e balconi del condominio', type: QuoteType.ESTERNI, externalArea: 320, workItems: [
    { id: 'e1', name: 'Ponteggio', qty: 1, price: 2800, billing: 'fixed' }, { id: 'e2', name: 'Lavaggio facciata', qty: 320, price: 4, billing: 'per_sqm' },
    { id: 'e3', name: 'Pittura ai silicati, due mani', qty: 320, price: 16, billing: 'per_sqm' }, { id: 'e4', name: 'Verniciatura ringhiere', qty: 6, price: 85, billing: 'fixed', optional: true }] },
  altri: { subject: 'Porte e termosifoni', workItems: [
    { id: 'a1', name: 'Smalto su porte interne', title: 'Zona notte', qty: 5, price: 95, billing: 'fixed' }, { id: 'a2', name: 'Verniciatura termosifoni', title: 'Tutta la casa', qty: 7, price: 45, billing: 'fixed' },
    { id: 'a3', name: 'Ripristino intonaco', qty: 6, price: 0, billing: 'per_sqm' }] },
  vuoto: { subject: 'Tinteggiatura interni', type: params.has('esterni') ? QuoteType.ESTERNI : params.has('interni') ? QuoteType.INTERNI : QuoteType.GENERICA, workItems: [], rooms: [], pricing: undefined },
};
if (params.get('theme') === 'dark') document.documentElement.classList.add('dark');

const initial: Quote = priced({
  id: 'mount-quote', quoteNumber: '7', type: QuoteType.GENERICA, date: '18/12/2026', subject: 'Tinteggiatura appartamento',
  rooms: [], totalCost: 0, discount: 0, customModules: [], workItems: rows(), pdfLanguage: 'it',
  ...(params.has('link') ? { clientKind: 'consumer' as const } : {}),
  ...(params.has('forfettario') ? { pricing: { vat: { mode: 'forfettario' as const } } } : {}),
  ...(params.has('esterni') ? { type: QuoteType.ESTERNI, externalArea: Number(params.get('area') ?? 0) } : {}),
  ...(params.has('interni') ? { type: QuoteType.INTERNI, rooms: [room], workItems: undefined } : {}),
  ...demos[params.get('demo') ?? ''],
});

async function seed() {
  await setUserScope(USER);
  if (params.has('sites')) {
    setPreference(`myllo:sites:${USER}`, 'ready');
    const site = (id: string, name: string, address: string, status: 'active' | 'archived') => ({ id, clientId: client.id, name, address, city: 'Torino', status, createdAt: '', updatedAt: '' });
    await cacheEntities(SITE_KIND, [site('s1', 'Casa al mare', 'Lungomare 8', 'active'), site('s2', 'Vecchio ufficio', 'Via Po 9', 'archived')]
      .map(value => ({ id: value.id, value, synced: value.updatedAt })), USER);
  }
  if (params.has('notes')) setPreference(`myllo:notes:${USER}`, 'ready');
  if (params.has('storage')) setPreference(`myllo:storage:${USER}`, 'ready');
  if (params.has('catalog')) {
    setPreference(`myllo:catalog:${USER}`, 'ready');
    const items = [
      buildItem({ name: 'Idropittura lavabile', category: 'tinteggiatura', unit: 'm2', priceCents: 700 }, { id: 'c1' }),
      buildItem({ name: 'Rasatura armata', category: 'rasatura', unit: 'm2', priceCents: 1400 }, { id: 'c2' }),
      buildItem({ name: 'Protezione pavimenti', category: 'protezioni', unit: 'corpo', priceCents: 8000 }, { id: 'c3' }),
      ...(params.has('painting') ? [buildItem({ name: 'Tinteggiatura', category: 'tinteggiatura', unit: 'm2', priceCents: 950 }, { id: 'c4' })] : []),
    ];
    await cacheEntities(CATALOG_KIND, items.map(value => ({ id: value.id, value, synced: value.updatedAt })), USER);
  }
  if (params.has('commerce')) {
    await cacheEntities('commercialSnapshot', [{ id: 'server', value: { records: [], deliveries: [], followUpAvailable: true } }], USER);
  }
}

if (params.has('link')) {
  localStorage.setItem('myllo.clientLinks', '1');
  localStorage.setItem('myllo.dataAgreement', `fixture-workspace:${AGREEMENT_VERSION}`);
}
const session = { session: null, isLoading: false, userId: USER, refreshSession: async () => false, signOut: async () => {}, sessionError: false, workspaceId: params.has('link') ? 'fixture-workspace' : null, lostWorkspaceId: null };

function Fixture() {
  const [quote, setQuote] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState('');
  const [copying, setCopying] = useState(false);
  if (params.get('view') === 'client') return <div className="workspace studio">
    <main className="workspace-main">
      <output data-testid="opened">{opened}</output>
      <ClientDetails client={{ info: client, quotes: [{ ...quote, workSite: { address: 'Lungomare 8', city: 'Torino', siteId: 's1' } }] }} onBack={() => {}} onEditClient={() => {}}
        onCreateQuote={() => {}} onOpenQuote={() => {}} onDeleteQuote={() => {}} onOpenSites={site => setOpened(site ? `site:${site.id}` : 'sites')} />
    </main>
  </div>;
  const shell = (page: ReactNode) => params.has('shell') ? <AppLayout section="quotes" onNavigate={() => {}}>{page}</AppLayout> : page;
  return <div className="workspace studio">
    {shell(<main id="workspace-main" className="workspace-main">
      <output className="sr-only" data-testid="opened">{opened}</output>
      <output className="sr-only" data-testid="stored">{JSON.stringify({
        workSite: quote.workSite ?? null,
        phases: [...quote.rooms.flatMap(item => item.referencePhotos ?? []), ...(quote.renderingPhotos ?? [])].map(photo => photo.phase ?? '-'),
        rows: quote.workItems?.length ?? 0, names: quote.workItems?.map(item => item.name), pricing: quote.pricing ?? null,
        optional: quote.workItems?.filter(item => item.optional).length ?? 0,
        rooms: quote.rooms.map(item => ({
          name: item.name, extras: item.extras.map(extra => `${extra.name}:${extra.price}`),
          photos: (item.referencePhotos ?? []).map(photo => photo.visibility ?? 'none'),
        })),
      })}</output>
      <QuoteEditor onCopy={() => setCopying(true)} onOpenPhotos={() => setOpened('photos')} selectedQuote={quote} selectedClientInfo={client} companySettings={settings} onBack={() => {}} onChangeAppearance={params.has('owner') ? () => { location.hash = '#/impostazioni/aspetto-pdf'; } : undefined}
        editingRoomId={editing} isRoomFormActive={!!editing} onAddRoom={() => setEditing('new')} onEditRoom={item => setEditing(item.id)} onCancelRoom={() => setEditing(null)}
        onSaveRoom={(updated, options) => { setQuote(updated); if (options?.close !== false) setEditing(null); return true; }} rememberStep={false}
        onUpdateQuote={async updated => { setQuote(updated); return true; }} />
    </main>)}
    <NewQuoteDialog open={copying} clients={[{ info: client, quotes: [quote] }, { info: OTHER, quotes: [] }]} clientId={client.id}
      copy={{ quoteId: quote.id, type: quote.type, clientId: client.id, title: quote.subject ?? '', otherTitle: copyTitle(quote, client) }}
      onClose={() => setCopying(false)} onCreate={(target: NewQuoteTarget, _type, subject) => {
        setCopying(false);
        setOpened(`copy:${target.kind === 'existing' ? target.clientId : `new:${target.name}:${target.phone ?? ''}`}:${subject}`);
      }} />
    {/* Same place as in index.tsx: at the top it would cover the quote header. */}
    <Toaster position="bottom-center" containerStyle={{ bottom: 'calc(16px + var(--app-toast-bottom, env(safe-area-inset-bottom, 0px)))' }} />
  </div>;
}

void seed().finally(() => createRoot(document.getElementById('root')!).render(
  <SessionContext.Provider value={session as never}><CrmContext.Provider value={!params.has('crmoff')}><NotesContext.Provider value={!params.has('notesoff')}><Fixture /></NotesContext.Provider></CrmContext.Provider></SessionContext.Provider>));
