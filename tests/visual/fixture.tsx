import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { customerMatches } from '../../src/domain/customer';
import { matchKey, quoteKey } from '../../src/domain/quote';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { ClientForm } from '../../components/ClientForm';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import type { Client } from '../../types';

// Synthetic data only. Open /tests/visual/ in the Vite development server.
const client = { info: { id: 'fixture', name: 'Maria Rossi', city: 'Torino', phone: '+39 011 1234567', email: 'maria@example.com', address: 'Via Roma 1', zip: '10100', province: 'TO', taxId: '', createdAt: '2025-01-01' }, quotes: [{ id: 'q1', subject: 'Lavori', quoteNumber: '2025/01-42', date: '2025-01-01', totalCost: 100 }] } as unknown as Client;
function Fixture() {
  const [savedClient, setSavedClient] = useState(client);
  const [view, setView] = useState('archive');
  const [documents, setDocuments] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'alphabetical' | 'alphabetical_reverse'>('newest');
  return <main className="studio workspace" style={{padding: 20}}>
    <nav style={{display: 'flex', gap: 12, marginBottom: 24}}><button onClick={() => setView('archive')}>Archivio</button><button onClick={() => setView('details')}>Cliente</button><button onClick={() => setView('form')}>Modulo</button><button onClick={() => document.documentElement.classList.toggle('dark')}>Tema</button><button onClick={() => setDocuments(!documents)}>Clienti / Preventivi</button></nav>
    {view === 'archive' && <Dashboard documents={documents} setDocuments={setDocuments} onOpenQuote={() => {}} filteredClients={customerMatches(savedClient.info, search) || savedClient.quotes.some(q => quoteKey(q).includes(matchKey(search))) ? [savedClient] : []} searchTerm={search} setSearchTerm={setSearch} sortOption={sort} setSortOption={setSort} onCreateClient={() => setView('form')} onOpenClient={() => setView('details')} onDeleteClient={() => {}} />}
    {view === 'details' && <ClientDetails client={savedClient} onBack={() => setView('archive')} onEditClient={() => setView('form')} onCreateQuote={() => {}} onOpenQuote={() => {}} onDeleteQuote={() => {}} />}
    {view === 'form' && <ClientForm initialData={savedClient.info} onSave={(info) => { setSavedClient(previous => ({ ...previous, info })); setView('details'); }} onCancel={() => setView('details')} />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
