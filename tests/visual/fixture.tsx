import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { customerMatches } from '../../src/domain/customer';
import { matchKey, quoteKey } from '../../src/domain/quote';
import { Dashboard } from '../../src/pages/Dashboard';
import { ClientDetails } from '../../src/pages/ClientDetails';
import { ClientForm } from '../../src/components/ClientForm';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import type { Client } from '../../types';
import type { SortOption } from '../../src/domain/clientSort';
import { pickFocusTarget } from '../../src/domain/focusReturn';

// Synthetic data only. Open /tests/visual/ in the Vite development server.
const client = { info: { id: 'fixture', name: 'Maria Rossi', city: 'Torino', phone: '+39 011 1234567', email: 'maria@example.com', address: 'Via Roma 1', zip: '10100', province: 'TO', taxId: '', createdAt: '2025-01-01' }, quotes: [{ id: 'q1', subject: 'Lavori', quoteNumber: '2025/01-42', date: '2025-01-01', totalCost: 100 }] } as unknown as Client;
function Fixture() {
  const [savedClient, setSavedClient] = useState(client);
  const [view, setView] = useState('archive');
  const [documents, setDocuments] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const opener = useRef<{ element: HTMLElement | null; id: string } | null>(null);
  const openForm = (next: 'create' | 'edit', openerId: string) => {
    const active = document.activeElement;
    opener.current = { element: active instanceof HTMLElement && active !== document.body ? active : null, id: openerId };
    setMode(next);
    setView('form');
  };
  // Mirrors the App focus return: restore the opener, then its stable id, then the page heading.
  useEffect(() => {
    if (view === 'form' || !opener.current) return;
    const previous = opener.current;
    opener.current = null;
    pickFocusTarget(previous.element, () => document.getElementById(previous.id), () => {
      const heading = document.querySelector<HTMLElement>('#workspace-main h1');
      if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      return heading;
    })?.focus();
  }, [view]);
  return <main id="workspace-main" className="studio workspace" style={{padding: 20}}>
    <nav style={{display: 'flex', gap: 12, marginBottom: 24}}><button onClick={() => setView('archive')}>Archivio</button><button onClick={() => setView('details')}>Cliente</button><button onClick={() => { setMode('edit'); setView('form'); }}>Modulo</button><button onClick={() => document.documentElement.classList.toggle('dark')}>Tema</button><button onClick={() => setDocuments(!documents)}>Clienti / Preventivi</button></nav>
    {view === 'archive' && <Dashboard documents={documents} setDocuments={setDocuments} onOpenQuote={() => {}} clients={[savedClient]} preferenceScope="fixture" onCreateQuote={() => {}} filteredClients={customerMatches(savedClient.info, search) || savedClient.quotes.some(q => quoteKey(q).includes(matchKey(search))) ? [savedClient] : []} searchTerm={search} setSearchTerm={setSearch} sortOption={sort} setSortOption={setSort} onCreateClient={() => openForm('create', 'new-client-action')} onOpenClient={() => setView('details')} onDeleteClient={() => {}} />}
    {view === 'details' && <ClientDetails client={savedClient} onBack={() => setView('archive')} onEditClient={() => openForm('edit', 'edit-client-action')} onCreateQuote={() => {}} onOpenQuote={() => {}} onDeleteQuote={() => {}} />}
    {view === 'form' && <ClientForm initialData={mode === 'edit' ? savedClient.info : undefined} existingClients={[savedClient.info]} onSave={(info) => { setSavedClient(previous => ({ ...previous, info })); setView('details'); }} onCancel={() => setView('details')} />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
