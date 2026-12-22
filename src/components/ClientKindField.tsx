// Who the quote is for: decides whether the PDF carries the right of withdrawal and is required by the
// customer link. Never preselected: the company knows, Myllo does not.
import React from 'react';
import type { ClientKind } from '../../types';
import { SegmentedControl } from '../../components/ui';

const HINT: Record<ClientKind, string> = {
  consumer: 'Il PDF avrà una pagina con il diritto di recesso di 14 giorni e il modulo. Se il contratto nasce da una visita a casa non richiesta dal cliente i giorni sono 30: in quel caso correggi il documento prima di farlo firmare.',
  business: 'Compra per la sua attività: il PDF non contiene il diritto di recesso.',
};

export const ClientKindField: React.FC<{ value: ClientKind | undefined; onChange: (kind: ClientKind) => void }> = ({ value, onChange }) => (
  <div className="grid gap-1">
    <SegmentedControl label="Per chi è questo preventivo?" value={value ?? ('' as ClientKind)} onChange={onChange}
      options={[{ value: 'consumer', label: 'Privato' }, { value: 'business', label: 'Azienda o professionista' }]} />
    <p role="status" className="m-0 text-sm text-ink-muted">{value ? HINT[value] : 'Serve per il link al cliente e per il diritto di recesso nel PDF.'}</p>
  </div>
);

export default ClientKindField;
