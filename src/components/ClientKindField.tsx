// Who the quote is for: decides whether the PDF carries the right of withdrawal and is required by the
// customer link. Never preselected: the company knows, Myllo does not.
import React from 'react';
import type { ClientKind } from '../../types';
import { SegmentedControl } from '../../components/ui';

const HINT: Record<ClientKind, string> = {
  consumer: 'Il PDF avrà la pagina sul diritto di recesso di 14 giorni, con il modulo. Se sei andato a casa sua senza che lo chiedesse, i giorni sono 30: correggi il testo prima della firma.',
  business: 'Compra per la sua attività: il PDF non avrà il diritto di recesso.',
};

export const ClientKindField: React.FC<{ value: ClientKind | undefined; onChange: (kind: ClientKind) => void }> = ({ value, onChange }) => (
  <div className="client-kind grid gap-1">
    <SegmentedControl label="Il cliente è" value={value ?? ('' as ClientKind)} onChange={onChange}
      options={[{ value: 'consumer', label: 'Privato' }, { value: 'business', label: 'Azienda o professionista' }]} />
    <p role="status" className="m-0 text-sm text-ink-muted">{value ? HINT[value] : 'Decide se il PDF riporta il diritto di recesso, e serve per mandare il link.'}</p>
  </div>
);

export default ClientKindField;
