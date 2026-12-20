import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from '../../src/pages/Dashboard';
import { readSort, persistSort, sortClients, type SortOption } from '../../src/domain/clientSort';
import '../../src/index.css';
import '../../src/styles/workspace.css';
import type { Client } from '../../types';

const long = 'Costruzioni_Edili_Internazionali_Fratelli_Montefiascone_Santangelo_e_Associati_Societa_a_Responsabilita_Limitata';
const mk = (id: string, name: string, createdAt: string) => ({ info: { id, name, city: 'Torino', phone: '', email: '', address: '', zip: '', province: '', taxId: '', createdAt }, quotes: [] }) as unknown as Client;
const clients = [mk('a', long, '2025-01-01'), mk('b', 'Zeta', '2025-02-01'), mk('c', 'Álvaro', '2025-03-01')];

function Fixture() {
  const [sort, setSort] = useState<SortOption>(() => readSort('fixture'));
  const [deleted, setDeleted] = useState<string[]>([]);
  return <main className="studio workspace" style={{ padding: 20 }}>
    <Dashboard documents={false} setDocuments={() => {}} onOpenQuote={() => {}}
      filteredClients={sortClients(clients, sort).filter(x => !deleted.includes(x.info.id))}
      searchTerm="" setSearchTerm={() => {}} sortOption={sort} setSortOption={v => { setSort(v); persistSort('fixture', v); }}
      onCreateClient={() => {}} onOpenClient={() => {}} onDeleteClient={id => setDeleted(d => [...d, id])} />
    <p data-testid="deleted">{deleted.join(',')}</p>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
