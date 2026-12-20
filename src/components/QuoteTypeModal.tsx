import React from 'react';
import { ChevronRight, Home, Building2, Wrench } from 'lucide-react';
import { Button, Dialog } from '../../components/ui';
import { QuoteType } from '../../types';
import { QUOTE_TYPE_COPY } from '../domain/quoteSteps';
import '../styles/quote-editor.css';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (type: QuoteType) => void;
}

const TYPES: { type: QuoteType; icon: React.ReactNode }[] = [
  { type: QuoteType.INTERNI, icon: <Home size={22} aria-hidden /> },
  { type: QuoteType.ESTERNI, icon: <Building2 size={22} aria-hidden /> },
  { type: QuoteType.GENERICA, icon: <Wrench size={22} aria-hidden /> },
];

/**
 * First choice of a new quote (#44). Same wording as the editor; every type then follows the same
 * four steps, so the choice only decides how the work is measured.
 */
export const LoginQuoteTypeModal: React.FC<Props> = ({ isOpen, onClose, onSelect }) => (
  <Dialog open={isOpen} onClose={onClose} variant="sheet" title="Nuovo preventivo"
    description="Scegli come misurare i lavori. Puoi aggiungere moduli, foto e note in ogni caso."
    footer={<Button variant="ghost" onClick={onClose}>Annulla</Button>}>
    <ul className="quote-type-list">
      {TYPES.map(({ type, icon }) => (
        <li key={type}>
          <button type="button" className="quote-type" onClick={() => onSelect(type)}>
            <span className="quote-type__icon">{icon}</span>
            <span className="quote-type__text">
              <span className="quote-type__label">{QUOTE_TYPE_COPY[type].label}</span>
              <span className="quote-type__hint">{QUOTE_TYPE_COPY[type].description}</span>
            </span>
            <ChevronRight size={20} aria-hidden className="quote-type__chevron" />
          </button>
        </li>
      ))}
    </ul>
  </Dialog>
);

export default LoginQuoteTypeModal;
