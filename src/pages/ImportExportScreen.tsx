import React from 'react';
import { ArrowDownUp } from 'lucide-react';
import { BackLink } from '../components/BackLink';

/** Placeholder for import and export (#65). */
export const ImportExportScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="page-missing ui-empty">
    <BackLink label="Impostazioni" onClick={onBack} />
    <span className="ui-empty__icon" aria-hidden="true"><ArrowDownUp size={28} /></span>
    <h1 className="ui-empty__title">Importa ed esporta</h1>
    <p className="ui-empty__description">Qui potrai importare i tuoi clienti ed esportare i tuoi dati. La funzione non è ancora disponibile.</p>
  </div>
);
