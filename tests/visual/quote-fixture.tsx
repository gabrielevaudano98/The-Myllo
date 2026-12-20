import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { QuoteEditor } from '../../src/pages/QuoteEditor';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { QuoteType, SurfaceType, type Quote, type ClientInfo, type CalculatedRoom } from '../../types';
import { SessionContext } from '../../src/contexts/SessionContext';
import { commitLocal } from '../../src/domain/saveOutcome';
import { priced } from '../../src/domain/quote';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import { LoginQuoteTypeModal } from '../../src/components/QuoteTypeModal';

const client: ClientInfo = {
  id: 'fixture-client', name: 'Cliente Sintetico', address: 'Via di prova 1', city: 'Torino', province: 'TO',
  zip: '10100', taxId: '', email: 'cliente@example.com', phone: '', createdAt: '2025-01-01', pdfLanguage: 'it',
};
const settings = { ...DEFAULT_SETTINGS, name: 'Bottega di prova', email: 'fixture@example.com', address: 'Via di prova 2', city: 'Torino' };
const initial: Quote = {
  id: 'fixture-quote', quoteNumber: '42', type: QuoteType.GENERICA, date: '18/12/2026',
  subject: 'Restauro pareti e porte', rooms: [], totalCost: 125, discount: 0,
  customModules: [], workItems: [{ id: 'w1', name: 'Rasatura parete', title: 'Soggiorno', qty: 5, price: 25, billing: 'per_sqm' }],
  pdfLanguage: 'it',
};
const room: CalculatedRoom = {
  id: 'room-1', name: 'Soggiorno', surfaceType: SurfaceType.ALL, priceMode: 'unified', paintType: 'Idropittura',
  paintCostPerSqm: 8, dimensions: { length: 0, width: 0, height: 0 }, areaWalls: 28, areaCeiling: 12, totalArea: 40,
  extras: [{ id: 'p', name: 'Tinteggiatura', type: 'per_sqm', price: 8 }], roomTotalCost: 320,
} as CalculatedRoom;
// No account in the fixture: room drafts stay disabled and nothing reaches IndexedDB.
const session = { session: null, isLoading: false, userId: null, refreshSession: async () => false, signOut: async () => {}, sessionError: false };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function Fixture() {
  const params = new URLSearchParams(location.search);
  const discountCase = params.get('discount');
  const rowsCase = params.get('rows');
  // #44 cases: ?subject=empty (step 1 validation), ?noemail=1 (email form in the summary), ?newquote=1 (type dialog).
  const [clientInfo, setClientInfo] = useState<ClientInfo>(() => params.has('noemail') ? { ...client, email: '' } : client);
  const [quote, setQuote] = useState(() => {
    if (params.get('subject') === 'empty') return { ...initial, subject: '' };
    if (params.get('rooms')) return priced({ ...initial, type: QuoteType.INTERNI, workItems: [], rooms: [room] });
    if (rowsCase) return { ...initial, type: params.get('type') === 'external' ? QuoteType.ESTERNI : QuoteType.GENERICA, externalArea: 10, totalCost: 0, workItems: [] };
    if (!discountCase) return initial;
    const discount = discountCase === 'legacy' ? -10 : discountCase === 'legacy-excess' ? 110 : 0;
    return { ...initial, discount, totalCost: discountCase === 'legacy-excess' ? 0 : 100 - discount,
      workItems: initial.workItems?.map(item => ({ ...item, qty: 4 })) };
  });
  const [writes, setWrites] = useState(0);
  const [failed, setFailed] = useState(false);
  const [roomForm, setRoomForm] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const slow = params.get('slow') ? 250 : 0;
  return <div className="workspace studio">
    <main className="workspace-main">
      <button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
      <button onClick={() => setFailed(previous => !previous)} aria-pressed={failed}>Simula errore salvataggio</button>
      {params.get('modules') && <output className="sr-only" data-testid="stored-modules">{JSON.stringify(quote.customModules || [])}</output>}
      {params.get('rooms') && <output className="sr-only" data-testid="stored-rooms">{JSON.stringify({ rooms: quote.rooms.map(r => r.name), totalCost: quote.totalCost, writes })}</output>}
      {(params.get('slow') || params.get('notes')) && <output className="sr-only" data-testid="stored-all">{JSON.stringify({ work: quote.workItems?.map(i => i.name), discount: quote.discount, notes: quote.notes || '', writes })}</output>}
      {rowsCase && <output className="sr-only" data-testid="stored-work">{JSON.stringify(quote.workItems)}</output>}
      {discountCase && <output className="break-all" data-testid="stored-quote">{JSON.stringify({ discount: quote.discount, totalCost: quote.totalCost, writes })}</output>}
      {/* Resume is opt-in here (?resume=1) so tests that reload the page start from step 1. */}
      {params.has('newquote') && <LoginQuoteTypeModal isOpen onClose={() => {}} onSelect={() => {}} />}
      <QuoteEditor selectedQuote={quote} selectedClientInfo={clientInfo} companySettings={settings} onBack={() => {}}
        onUpdateClient={params.has('noemail') ? async info => { setClientInfo(info); return true; } : undefined}
        rememberStep={params.has('resume')}
        editingRoomId={roomForm.id} isRoomFormActive={roomForm.open}
        onAddRoom={() => setRoomForm({ open: true, id: null })} onEditRoom={r => setRoomForm({ open: true, id: r.id })}
        onCancelRoom={() => setRoomForm({ open: false, id: null })}
        // Mirrors App.handleSaveRoom: close the form only after the (simulated) local commit.
        onSaveRoom={async updated => {
          const outcome = await commitLocal(async () => {
            if (slow) await wait(slow);
            if (failed) throw new DOMException('Synthetic IndexedDB failure', 'UnknownError');
            setQuote(updated);
            setWrites(previous => previous + 1);
            return true;
          }, navigator.onLine);
          if (outcome.ok) setRoomForm({ open: false, id: null });
          return outcome;
        }}
        onUpdateQuote={async updated => {
          if (slow) await wait(slow);
          if (failed) return false;
          setQuote(updated);
          setWrites(previous => previous + 1);
          return true;
        }}/>
    </main>
    <Toaster/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<SessionContext.Provider value={session as any}><Fixture/></SessionContext.Provider>);
