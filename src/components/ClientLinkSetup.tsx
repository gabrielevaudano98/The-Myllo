// What is still missing before the customer link can be created, one line each with its own action.
import React, { useState } from 'react';
import type { CompanySettings } from '../../types';
import { Button, InlineStatus } from '../../components/ui';
import type { LinkRequirements } from '../domain/clientLinkRules';
import { importWithRetry } from '../services/chunkRecovery';

const AgreementDialog = React.lazy(() => importWithRetry(() => import('./DataAgreement')).then(m => ({ default: m.AgreementDialog })));

export interface ClientLinkSetupProps {
  missing: LinkRequirements;
  company: CompanySettings;
  workspaceId: string | null;
  isOwner: boolean;
  online: boolean;
  onCompleteProfile?: () => void;
  onAgreementAccepted: () => void;
}

export const ClientLinkSetup: React.FC<ClientLinkSetupProps> = ({ missing, company, workspaceId, isOwner, online, onCompleteProfile, onAgreementAccepted }) => {
  const [reading, setReading] = useState(false);
  // The agreement names the company: the profile comes first.
  const canAccept = isOwner && online && !!workspaceId && missing.profile.length === 0;
  return (
    <InlineStatus tone="info" live="off" title="Per mandare il link al cliente">
      <ul className="m-0 list-disc pl-5">
        {missing.profile.length > 0 && <li className="mb-2">
          Completa il profilo dell’impresa. Manca: {missing.profile.join(', ')}.
          {onCompleteProfile && <div className="pt-1"><Button variant="outline" onClick={onCompleteProfile}>Completa profilo</Button></div>}
        </li>}
        {missing.agreement && <li className="mb-2">
          {isOwner ? 'Accetta l’accordo sui dati dei clienti.' : 'Il Titolare deve accettare l’accordo sui dati dei clienti, in Impostazioni › Importa, esporta e privacy.'}
          {canAccept && <div className="pt-1"><Button variant="outline" onClick={() => setReading(true)}>Leggi l’accordo</Button></div>}
          {isOwner && !online && ' Serve la connessione.'}
        </li>}
        {missing.clientKind && <li className="mb-2">Scegli se il cliente è un privato o un’azienda.</li>}
      </ul>
      {reading && workspaceId && <React.Suspense fallback={null}>
        <AgreementDialog open onClose={() => setReading(false)} workspaceId={workspaceId} company={company}
          onAccepted={() => { setReading(false); onAgreementAccepted(); }} />
      </React.Suspense>}
    </InlineStatus>
  );
};

export default ClientLinkSetup;
