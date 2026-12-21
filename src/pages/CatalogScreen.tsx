import React from 'react';
import { Tags } from 'lucide-react';
import { BackLink } from '../components/BackLink';

/** Placeholder for the price list (#53). */
export const CatalogScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="page-missing ui-empty">
    <BackLink label="Impostazioni" onClick={onBack} />
    <span className="ui-empty__icon" aria-hidden="true"><Tags size={28} /></span>
    <h1 className="ui-empty__title">I miei prezzi</h1>
    <p className="ui-empty__description">Qui potrai salvare i prezzi delle tue lavorazioni e riusarli nei preventivi. La funzione non è ancora disponibile.</p>
  </div>
);
