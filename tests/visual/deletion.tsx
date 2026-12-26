import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { Dashboard } from '../../src/pages/Dashboard';
import { ConfirmationModal } from '../../src/components/ConfirmationModal';
import { showUndoToast } from '../../src/components/UndoToast';
import { createDeferredDeletions } from '../../src/domain/deferredDeletion';
import { deleteClientConfirmation, deletedClientNotice } from '../../src/domain/deleteConfirmation';
import { sortClients, type SortOption } from '../../src/domain/clientSort';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import { QuoteType, type Client, type Quote } from '../../types';

// Synthetic fixture for #50. It wires the same pieces App/useClientData use
// (confirmation text, deferred deletion, undo toast) around a fake outbox so
// the browser can verify the interaction. Query: ?window=<ms> shortens the undo window.
const params = new URLSearchParams(location.search);
const windowMs = Number(params.get('window') || 8000);
const quote = (id: string, subject: string, quoteNumber?: string) =>
  ({ id, subject, type: QuoteType.INTERNI, totalCost: 100, date: '01/02/2026', quoteNumber, rooms: [], discount: 0 }) as Quote;
const mk = (id: string, name: string, quotes: Quote[]) =>
  ({ info: { id, name, city: 'Torino', phone: '', email: '', address: '', zip: '', province: '', taxId: '', createdAt: '2025-01-01' }, quotes }) as unknown as Client;
const seed: Client[] = [
  mk('a', 'Rossi Costruzioni', [quote('q1', 'Bagno', '2026/1'), quote('q2', 'Facciata', '2026/2')]),
  mk('b', 'Verdi', []),
];

function Fixture() {
  const [hidden, setHidden] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [outbox, setOutbox] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [sheet, setSheet] = useState('');
  const deferred = useRef(createDeferredDeletions(windowMs)).current;
  useEffect(() => {
    const flush = () => { void deferred.flush(); };
    const visibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', visibility); };
  }, [deferred]);
  const clients = useMemo(() => seed.filter(c => !removed.includes(c.info.id) && !hidden.includes(c.info.id)), [hidden, removed]);
  const sort: SortOption = 'newest';
  const opened = clients.find(c => c.info.id === sheet);
  const target = seed.find(c => c.info.id === confirm);
  const text = target && deleteClientConfirmation(target);
  const commit = (id: string) => {
    const key = `client:${id}`;
    if (!deferred.schedule(key, async () => { setOutbox(o => [...o, `deleteClient:${id}`]); setRemoved(r => [...r, id]); setHidden(h => h.filter(x => x !== id)); })) return;
    setHidden(h => [...h, id]);
    showUndoToast(key, deletedClientNotice(seed.find(c => c.info.id === id)!.info.name), () => { if (deferred.undo(key)) setHidden(h => h.filter(x => x !== id)); }, windowMs,
      'Altre azioni per ' + seed.find(c => c.info.id === id)!.info.name);
  };
  return <main id="workspace-main" tabIndex={-1} className="studio workspace workspace-main">
    {opened ? <ClientDetails client={opened} commercial={null} onBack={() => setSheet('')} onEditClient={() => {}} onCreateQuote={() => {}} onOpenQuote={() => {}}
      onDeleteQuote={() => {}} onDeleteClient={() => setConfirm(opened.info.id)} /> : <Dashboard documents={false} setDocuments={() => {}} onOpenQuote={() => {}} clients={clients} filteredClients={sortClients(clients, sort)}
      preferenceScope="fixture" searchTerm="" setSearchTerm={() => {}} sortOption={sort} setSortOption={() => {}}
      onCreateClient={() => {}} onOpenClient={id => setSheet(id)} onDeleteClient={id => setConfirm(id)} onCreateQuote={() => {}} />}
    {text && <ConfirmationModal isOpen title={text.title} message={text.message} details={text.details} confirmLabel={text.confirmLabel} isDanger
      alternative={text.alternativeLabel ? { label: text.alternativeLabel, onSelect: () => { setSheet(confirm!); setConfirm(null); } } : undefined}
      onConfirm={() => { const id = confirm!; setConfirm(null); setSheet(''); commit(id); }} onCancel={() => setConfirm(null)} />}
    <output data-testid="outbox" className="sr-only">{outbox.join(',')}</output>
    <output data-testid="sheet" className="sr-only">{sheet}</output>
    <Toaster />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
