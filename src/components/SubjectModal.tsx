import React, { useState, useEffect } from 'react';
import { Button } from '../../components/Button';
import Portal from '../../components/Portal';

interface SubjectModalProps {
  isOpen: boolean;
  initial?: string;
  onCancel: () => void;
  onConfirm: (subject: string) => void;
  isBusy?: boolean;
  error?: string;
}

export const SubjectModal: React.FC<SubjectModalProps> = ({ isOpen, initial = '', onCancel, onConfirm, isBusy = false, error }) => {
  const [value, setValue] = useState(initial);
  const maxLen = 55;

  useEffect(() => {
    if (isOpen) {
      setValue(initial || '');
      setTimeout(() => {
        const el = document.getElementById('subject-input') as HTMLInputElement | null;
        el?.focus();
        el?.select();
      }, 50);
    }
  }, [isOpen, initial]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    const trimmed = (value || '').trim().slice(0, maxLen);
    onConfirm(trimmed);
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-6 border border-slate-100 dark:border-slate-700">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Oggetto preventivo</h3>
          <p className="text-sm text-slate-500 mb-4">Inserisci l'oggetto del preventivo (massimo {maxLen} caratteri). Questo testo verrà mostrato nella lista dei preventivi.</p>

          <input
            id="subject-input" aria-label="Oggetto preventivo" disabled={isBusy}
            type="text"
            maxLength={maxLen}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Es. Tinteggiatura appartamento 70mq"
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 bg-slate-50 dark:bg-slate-900 outline-none mb-2 pl-4"
          />
          <div className="text-xs text-slate-400 mb-4">{value.length}/{maxLen}</div>

          {error && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex gap-3 justify-end">
            <Button variant="secondary" onClick={onCancel} disabled={isBusy}>Annulla</Button>
            <Button onClick={handleConfirm} disabled={!value.trim() || isBusy} className="bg-brand-600 text-white">{isBusy ? "Creazione…" : "Crea preventivo"}</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default SubjectModal;