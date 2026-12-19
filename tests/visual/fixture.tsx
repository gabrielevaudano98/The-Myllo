import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { ClientForm } from '../../components/ClientForm';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import type { Client } from '../../types';

// Synthetic data only. Open /tests/visual/ in the Vite development server.
const client = { info: { id: 'fixture', name: 'Maria Rossi', city: 'Torino', phone: '+39 011 1234567', email: 'maria@example.com', address: 'Via Roma 1', zip: '10100', province: 'TO', taxId: '', createdAt: '2025-01-01' }, quotes: [] } as Client;
function Fixture() {
  const [view, setView] = useState('archive');
  const [documents, setDocuments] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'alphabetical' | 'alphabetical_reverse'>('newest');
  return <main className="studio workspace" style={{padding: 20}}>
    <nav style={{display: 'flex', gap: 12, marginBottom: 24}}><button onClick={() => setView('archive')}>Archivio</button><button onClick={() => setView('details')}>Cliente</button><button onClick={() => setView('form')}>Modulo</button><button onClick={() => document.documentElement.classList.toggle('dark')}>Tema</button><button onClick={() => setDocuments(!documents)}>Clienti / Preventivi</button></nav>
    {view === 'archive' && <Dashboard documents={documents} setDocuments={setDocuments} onOpenQuote={() => {}} filteredClients={search && !client.info.name.toLowerCase().includes(search.toLowerCase()) ? [] : [client]} searchTerm={search} setSearchTerm={setSearch} sortOption={sort} setSortOption={setSort} onCreateClient={() => setView('form')} onOpenClient={() => setView('details')} onDeleteClient={() => {}} />}
    {view === 'details' && <ClientDetails client={client} onBack={() => setView('archive')} onEditClient={() => setView('form')} onCreateQuote={() => {}} onOpenQuote={() => {}} onDeleteQuote={() => {}} />}
    {view === 'form' && <ClientForm initialData={client.info} onSave={() => setView('details')} onCancel={() => setView('details')} />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
