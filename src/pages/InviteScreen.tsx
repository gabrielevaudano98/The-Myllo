import React from 'react';
import { UserPlus } from 'lucide-react';
import { BackLink } from '../components/BackLink';

/** Placeholder for accepting an invitation (#55). The token is not read, stored or shown yet. */
export const InviteScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="page-missing ui-empty">
    <BackLink label="Home" onClick={onBack} />
    <span className="ui-empty__icon" aria-hidden="true"><UserPlus size={28} /></span>
    <h1 className="ui-empty__title">Invito</h1>
    <p className="ui-empty__description">L’accettazione degli inviti non è ancora disponibile. Conserva il link e riprova più avanti.</p>
  </div>
);
