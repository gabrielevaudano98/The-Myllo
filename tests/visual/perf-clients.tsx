// Performance baseline fixture (#49): the real client archive with N synthetic clients.
// /tests/visual/perf-clients.html?clients=100|1000. Deterministic data, no network, no real people.
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import { Dashboard } from '../../src/pages/Dashboard';
import { customerMatches } from '../../src/domain/customer';
import { sortClients, type SortOption } from '../../src/domain/clientSort';
import { QuoteType, type Client } from '../../types';

const count = Math.max(0, Math.min(5000, Number(new URLSearchParams(location.search).get('clients')) || 100));
const first = ['Anna', 'Bruno', 'Carla', 'Dario', 'Elena', 'Franco', 'Giulia', 'Luca', 'Marta', 'Nico'];
const last = ['Esempio', 'Prova', 'Fittizio', 'Modello', 'Demo', 'Saggio', 'Bozza', 'Campione', 'Test', 'Sintetico'];
const cities = ['Torino', 'Moncalieri', 'Chieri', 'Rivoli', 'Settimo'];

export function syntheticClients(n: number): Client[] {
  return Array.from({ length: n }, (_, i) => ({
    info: {
      id: `perf-${i}`, name: `${first[i % 10]} ${last[Math.floor(i / 10) % 10]} ${i}`, city: cities[i % 5],
      phone: `+39 011 ${String(1000000 + i).slice(1)}`, email: `cliente${i}@example.invalid`, address: `Via Prova ${i % 90 + 1}`,
      zip: '10100', province: 'TO', taxId: '', createdAt: new Date(Date.UTC(2025, i % 12, (i % 27) + 1)).toISOString(),
    },
    quotes: i % 3 === 0 ? [{
      id: `perf-q-${i}`, subject: `Tinteggiatura ${i}`, quoteNumber: `2026/${String(i).padStart(4, '0')}`,
      date: '14/12/2026', totalCost: 500 + i, createdAt: '2026-12-14T09:00:00Z', type: QuoteType.INTERNI, rooms: [], discount: 0,
    }] : [],
  })) as unknown as Client[];
}

const noop = () => {};

function Fixture() {
  const clients = useMemo(() => syntheticClients(count), []);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const sorted = useMemo(() => sortClients(clients, sort), [clients, sort]);
  const filtered = useMemo(() => sorted.filter(c => !search || customerMatches(c.info, search)), [sorted, search]);
  return <main id="workspace-main" className="workspace-main safe-main">
    <Dashboard documents={false} setDocuments={noop} onOpenQuote={noop} clients={clients} preferenceScope="perf"
      filteredClients={filtered} searchTerm={search} setSearchTerm={setSearch} sortOption={sort} setSortOption={setSort}
      onCreateClient={noop} onOpenClient={noop} onDeleteClient={noop} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
