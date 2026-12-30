import { SettingsFrame } from '../../src/components/SettingsFrame';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ImportView } from '../../src/pages/ImportExportScreen';
import { YourDataView } from '../../src/components/YourDataSection';
import type { ClientInfo } from '../../types';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Import and «I tuoi dati» with synthetic data and no network (#65, #63).
// ?role=member ; &theme=dark
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');

const existing: ClientInfo[] = [{ id: 'a', name: 'Mario Rossi', phone: '+39 333 1234567', email: '', address: '', city: 'Como', zip: '', province: '', taxId: '', createdAt: '2026-01-01' }];

function Fixture() {
  const [log, setLog] = useState('');
  return <main className="studio workspace workspace-main">
    <SettingsFrame current="dati" settings={DEFAULT_SETTINGS} onOpen={() => {}}><div className="your-data">
      <h1>Importa, esporta e privacy</h1>
      <ImportView existing={existing} onImport={async changes => setLog(changes.map(c => `${c.operation}:${c.client.name}`).join(','))} />
      <YourDataView isOwner={params.get('role') !== 'member'} shared={params.get('role') === 'member'}
        onExport={async kind => setLog(kind)} onCloseAccount={async () => setLog('closed')} />
      <output data-testid="log">{log}</output>
    </div></SettingsFrame>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
