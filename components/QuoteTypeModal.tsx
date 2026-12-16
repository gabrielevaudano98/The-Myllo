import React, { useState } from 'react';
import { Button } from './Button';
import { QuoteType } from '../types';
import Portal from './Portal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (type: QuoteType, lang?: string) => void;
}

export const QuoteTypeModal: React.FC<Props> = ({ isOpen, onClose, onSelect }) => {
  const [lang, setLang] = useState<string>('it');

  if (!isOpen) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-100 dark:border-slate-700">
          <h3 className="text-lg font-bold mb-2">Nuovo Preventivo</h3>
          <p className="text-sm text-slate-500 mb-4">Scegli il tipo di preventivo da creare e la lingua del PDF:</p>

          <div className="grid gap-3 mb-4">
            <button onClick={() => onSelect(QuoteType.INTERNI, lang)} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left">
              <div className="font-bold">Interni</div>
              <div className="text-xs text-slate-500">Stanza per stanza (flusso già esistente)</div>
            </button>

            <button onClick={() => onSelect(QuoteType.ESTERNI, lang)} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left">
              <div className="font-bold">Esterni</div>
              <div className="text-xs text-slate-500">Metratura totale + lavorazioni (no stanze)</div>
            </button>

            <button onClick={() => onSelect(QuoteType.GENERICA, lang)} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-left">
              <div className="font-bold">Lavorazione Generica</div>
              <div className="text-xs text-slate-500">Seleziona modelli e assegna un prezzo (fisso / €/mq / ore)</div>
            </button>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-bold text-slate-500 mb-2">Lingua PDF</label>
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm outline-none">
              <option value="it">Italiano</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="de">Deutsch</option>
              <option value="pl">Polski</option>
            </select>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Annulla</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default QuoteTypeModal;