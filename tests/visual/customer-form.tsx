import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ClientInfo } from '../../types';
import { ClientForm } from '../../src/components/ClientForm';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// All records below are synthetic; this fixture never writes an archive or calls a provider.
const sample: ClientInfo = {
  id: 'fixture-customer', name: 'Ésempio Demo', phone: '+39 000 1234567', email: 'demo@example.invalid',
  address: 'Indirizzo demo', city: 'Città demo', zip: 'A0A 0A0', province: 'Regione demo',
  taxId: 'DEMO-123', createdAt: '2025-01-01T00:00:00.000Z', pdfLanguage: 'pl',
};
const options = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', options.get('theme') === 'dark');

function Fixture() {
  const [attempts, setAttempts] = useState<ClientInfo[]>([]);
  const [saved, setSaved] = useState<ClientInfo | null>(null);
  const [canceled, setCanceled] = useState(false);
  const [opened, setOpened] = useState('');
  const [quoting, setQuoting] = useState(false);
  return <div className="studio workspace"><main className="workspace-main">
    {!saved && !canceled ? <ClientForm
      initialData={options.has('edit') ? sample : undefined}
      existingClients={options.has('empty') ? [] : [sample]}
      onCancel={() => setCanceled(true)}
      onOpenExisting={client => { setOpened(client.name); setCanceled(true); }}
      onSaveAndQuote={async info => { setAttempts(previous => [...previous, info]); setQuoting(true); setSaved(info); }}
      onSave={async info => {
        setAttempts(previous => [...previous, info]);
        await new Promise(resolve => setTimeout(resolve, options.has('slow') && attempts.length === 0 ? 3000 : 300));
        if (options.has('failFirst') && attempts.length === 0) throw new Error('Errore sintetico');
        setSaved(info);
      }}
    /> : <h1>{saved ? (quoting ? 'Cliente salvato, avanti col preventivo' : 'Cliente salvato') : opened ? 'Aperto ' + opened : 'Creazione annullata'}</h1>}
    <output hidden data-testid="attempts">{JSON.stringify(attempts)}</output>
  </main></div>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
