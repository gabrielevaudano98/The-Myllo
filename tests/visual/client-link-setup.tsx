// What the company does before the first customer link (legal phase 1), with the real agreement adapter;
// the spec mocks auth and Data API.   ?theme=dark&member=1&profile=missing&section=1
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ClientKind, CompanySettings } from '../../types';
import { ClientKindField } from '../../src/components/ClientKindField';
import { ClientLinkSetup } from '../../src/components/ClientLinkSetup';
import { DataAgreementSection } from '../../src/components/DataAgreement';
import { linkRequirements } from '../../src/domain/clientLinkRules';
import { setUserScope } from '../../src/services/offline';
import '../../src/index.css';
import '../../src/styles/your-data.css';

const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.classList.add('dark');
const company = { name: 'Ditta Colori', address: 'Via Roma 1', city: 'Torino', email: 'info@ditta.example',
  vat: params.get('profile') === 'missing' ? '' : '01234567890' } as CompanySettings;
const isOwner = !params.has('member');

function Setup() {
  const [clientKind, setClientKind] = useState<ClientKind>();
  const [agreed, setAgreed] = useState(false);
  const missing = linkRequirements(company, { clientKind }, agreed);
  return <div className="grid gap-4">
    <ClientKindField value={clientKind} onChange={setClientKind} />
    {missing ? <ClientLinkSetup missing={missing} company={company} workspaceId="ws" isOwner={isOwner} online
      onCompleteProfile={() => undefined} onAgreementAccepted={() => setAgreed(true)} /> : <p role="status">Link pronto</p>}
  </div>;
}

void setUserScope('fixture-user').then(() => createRoot(document.getElementById('root')!).render(
  <main style={{ padding: 16, maxWidth: 640 }}>
    <h1 className="sr-only">Invio del preventivo</h1>
    {params.has('section') ? <div className="your-data"><DataAgreementSection workspaceId="ws" company={company} isOwner={isOwner} /></div> : <Setup />}
  </main>));
