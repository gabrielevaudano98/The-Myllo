import React from 'react';
import { Button } from '../../components/Button';
import { QuoteType } from '../../types';
import Portal from '../../components/Portal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (type: QuoteType) => void;
}

export const LoginQuoteTypeModal: React.FC<Props> = ({ isOpen, onClose, onSelect }) => {
  if (!isOpen) return null;

  return (
    <Portal>
      <div role="dialog" aria-modal="true" aria-label="Nuovo preventivo" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-100 dark:border-slate-700">
          <h3 className="text-lg font-bold mb-2">Nuovo Preventivo</h3>
          <p className="text-sm text-slate-500 mb-6">Scegli il tipo di preventivo da creare:</p>

          <div className="grid gap-3 mb-6">
            <button onClick={() => onSelect(QuoteType.INTERNI)} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left hover:border-brand-500 transition-all">
              <div className="font-bold">Interni · pareti e soffitti</div>
              <div className="text-xs text-slate-500">Calcola le superfici stanza per stanza</div>
            </button>

            <button onClick={() => onSelect(QuoteType.ESTERNI)} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left hover:border-brand-500 transition-all">
              <div className="font-bold">Esterni · facciate</div>
              <div className="text-xs text-slate-500">Indica i metri quadrati e le lavorazioni</div>
            </button>

            <button onClick={() => onSelect(QuoteType.GENERICA)} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left hover:border-brand-500 transition-all">
              <div className="font-bold">Altri lavori</div>
              <div className="text-xs text-slate-500">Ripristini e finiture a corpo, a ore o a m²</div>
            </button>
          </div>

          <div className="flex justify-end">
            <Button variant="secondary" onClick={onClose}>Annulla</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default LoginQuoteTypeModal;