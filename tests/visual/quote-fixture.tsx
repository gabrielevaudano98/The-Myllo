import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { QuoteEditor } from '../../src/pages/QuoteEditor';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { QuoteType, SurfaceType, type Quote, type ClientInfo, type CalculatedRoom } from '../../types';
import { SessionContext } from '../../src/contexts/SessionContext';
import { commitLocal } from '../../src/domain/saveOutcome';
import { priced } from '../../src/domain/quote';
import { clearQuoteConflict, getQuoteConflict, reportQuoteConflict } from '../../src/hooks/useQuoteConflict';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import { NewQuoteDialog } from '../../src/components/NewQuoteDialog';
import AppLayout from '../../src/components/AppLayout';
import { ConfirmationModal } from '../../src/components/ConfirmationModal';
import { useWorkspaceRouter } from '../../src/navigation/useWorkspaceRouter';
import { roomRouteFallback, sectionRoot } from '../../src/navigation/routes';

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
// Without an account room drafts stay disabled and nothing reaches IndexedDB. ?account=1 signs in a
// synthetic user, so the room form also runs its draft writer as it does in production.
const session = { session: null, isLoading: false, userId: new URLSearchParams(location.search).has('account') ? 'fixture-user' : null, refreshSession: async () => false, signOut: async () => {}, sessionError: false, workspaceId: null, lostWorkspaceId: null };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface RoomControl {
  editingRoomId: string | null;
  isRoomFormActive: boolean;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onCancelRoom: () => void;
  /** After a successful room write: closes the form unless `close: false`, as App does. */
  afterSave: (options?: { close?: boolean }) => void;
  shell: (editor: React.ReactNode) => React.ReactElement;
}

/** Default: the room form is local state, no URL. */
function useLocalRooms(): RoomControl {
  const [roomForm, setRoomForm] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const close = () => setRoomForm({ open: false, id: null });
  return {
    editingRoomId: roomForm.id, isRoomFormActive: roomForm.open,
    onAddRoom: () => setRoomForm({ open: true, id: null }), onEditRoom: r => setRoomForm({ open: true, id: r.id }),
    onCancelRoom: close, afterSave: options => { if (options?.close !== false) close(); },
    shell: editor => <>{editor}</>,
  };
}

/** ?router=1: the workspace router, navigation bar and leave dialog, wired like App (#41/#43). */
function useRoutedRooms(quote: Quote): RoomControl {
  const router = useWorkspaceRouter();
  const { route, navigate, back } = router;
  const fallback = roomRouteFallback(route, { acceptsRooms: quote.type === QuoteType.INTERNI, rooms: quote.rooms });
  useEffect(() => { if (fallback) navigate(fallback, { replace: true, force: true }); });
  const inEditor = (route.name === 'quote' || route.name === 'room') && route.quoteId === quote.id;
  const roomOpen = route.name === 'room' && !fallback;
  return {
    editingRoomId: roomOpen && route.name === 'room' ? route.roomId : null, isRoomFormActive: roomOpen,
    onAddRoom: () => navigate({ name: 'room', quoteId: quote.id, roomId: null }, { force: true }),
    onEditRoom: r => navigate({ name: 'room', quoteId: quote.id, roomId: r.id }, { force: true }),
    onCancelRoom: () => back({ force: true }),
    afterSave: options => { if (options?.close !== false) back({ force: true }); },
    shell: editor => <AppLayout section={router.section} onNavigate={section => navigate(sectionRoot[section])}>
      <main id="workspace-main" tabIndex={-1} className="workspace-main">
        {inEditor ? editor : <h1>Archivio {route.name}</h1>}
      </main>
      <ConfirmationModal isOpen={!!router.pending} title="Uscire senza salvare?" message="Le modifiche non salvate in questa schermata andranno perse."
        confirmLabel="Esci senza salvare" isDanger onConfirm={() => router.pending?.confirm()} onCancel={() => router.pending?.cancel()} />
    </AppLayout>,
  };
}
const useRooms: (quote: Quote) => RoomControl = new URLSearchParams(location.search).has('router') ? useRoutedRooms : useLocalRooms;

function Fixture() {
  const params = new URLSearchParams(location.search);
  const discountCase = params.get('discount');
  const rowsCase = params.get('rows');
  // #44 cases: ?subject=empty (step 1 validation), ?noemail=1 (email form in the summary), ?newquote=1 (type dialog).
  const [clientInfo, setClientInfo] = useState<ClientInfo>(() => params.has('noemail') ? { ...client, email: '' } : client);
  const [quote, setQuote] = useState(() => {
    // A photo whose file cannot be read (#81): the PDF is not created without asking.
    if (params.get('photos') === 'broken') return { ...initial, renderingPhotos: [{ id: 'foto-rotta', dataUrl: 'data:image/png;base64,AAAA', description: 'Parete nord' }] };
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
  const [openedClient, setOpenedClient] = useState(false);
  // ?conflict=1|deleted (#30): mirrors useClientData — the first save finds the
  // stored copy changed elsewhere; later saves wait for the user's choice.
  const conflictReported = useRef(false);
  const rooms = useRooms(quote);
  const slow = params.get('slow') === 'long' ? 1000 : params.get('slow') ? 250 : 0;
  const editor = <QuoteEditor selectedQuote={quote} selectedClientInfo={clientInfo} companySettings={settings} onBack={() => {}}
        onOpenClient={() => setOpenedClient(true)}
        onUpdateClient={params.has('noemail') ? async info => { setClientInfo(info); return true; } : undefined}
        rememberStep={params.has('resume')}
        editingRoomId={rooms.editingRoomId} isRoomFormActive={rooms.isRoomFormActive}
        onAddRoom={rooms.onAddRoom} onEditRoom={rooms.onEditRoom}
        onCancelRoom={rooms.onCancelRoom}
        // Mirrors App.handleSaveRoom: close the form only after the (simulated) local commit.
        onSaveRoom={async (updated, options) => {
          const outcome = await commitLocal(async () => {
            if (slow) await wait(slow);
            if (failed) throw new DOMException('Synthetic IndexedDB failure', 'UnknownError');
            setQuote(updated);
            setWrites(previous => previous + 1);
            return true;
          }, navigator.onLine);
          if (outcome.ok) rooms.afterSave(options);
          return outcome;
        }}
        onUpdateQuote={async updated => {
          if (slow) await wait(slow);
          if (failed) return false;
          if (params.has('conflict')) {
            if (!conflictReported.current) {
              conflictReported.current = true;
              reportQuoteConflict({ quoteId: updated.id, current: 'r-altra-scheda', deleted: params.get('conflict') === 'deleted' });
              return false;
            }
            const conflict = getQuoteConflict(updated.id);
            if (conflict && !conflict.overwrite) return false;
            if (conflict) clearQuoteConflict(updated.id);
          }
          setQuote(updated);
          setWrites(previous => previous + 1);
          return true;
        }}/>;
  if (params.has('router')) return <div className="workspace studio">
    {params.get('rooms') && <output className="sr-only" data-testid="stored-rooms">{JSON.stringify({ rooms: quote.rooms.map(r => r.name), totalCost: quote.totalCost, writes })}</output>}
    {rooms.shell(editor)}
    <Toaster/>
  </div>;
  return <div className="workspace studio">
    <main className="workspace-main">
      <button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
      <button onClick={() => setFailed(previous => !previous)} aria-pressed={failed}>Simula errore salvataggio</button>
      {openedClient && <output className="sr-only" data-testid="opened-client">{clientInfo.id}</output>}
      {params.get('modules') && <output className="sr-only" data-testid="stored-modules">{JSON.stringify(quote.customModules || [])}</output>}
      {params.get('rooms') && <output className="sr-only" data-testid="stored-rooms">{JSON.stringify({ rooms: quote.rooms.map(r => r.name), totalCost: quote.totalCost, writes })}</output>}
      {(params.get('slow') || params.get('notes') || params.get('conflict')) && <output className="sr-only" data-testid="stored-all">{JSON.stringify({ work: quote.workItems?.map(i => i.name), discount: quote.discount, notes: quote.notes || '', writes })}</output>}
      {rowsCase && <output className="sr-only" data-testid="stored-work">{JSON.stringify(quote.workItems)}</output>}
      {discountCase && <output className="break-all" data-testid="stored-quote">{JSON.stringify({ discount: quote.discount, totalCost: quote.totalCost, writes })}</output>}
      {/* Resume is opt-in here (?resume=1) so tests that reload the page start from step 1. */}
      {params.has('newquote') && <NewQuoteDialog open onClose={() => {}} fixedClient={{ id: client.id, name: client.name }} onCreate={() => {}} />}
      {editor}
    </main>
    <Toaster/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<SessionContext.Provider value={session as any}><Fixture/></SessionContext.Provider>);
