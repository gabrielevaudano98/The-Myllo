import React, { useEffect, useRef } from 'react';
import '../styles/pdf-dialogs.css';

interface Props {
  isOpen: boolean;
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onContinue: () => void;
}

/** Asked before leaving the description step with unconfirmed module changes (#88). */
export const ModuleLeaveDialog: React.FC<Props> = ({ isOpen, canSave, onSave, onDiscard, onContinue }) => {
  const continueRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    continueRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onContinue(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onContinue]);
  if (!isOpen) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="module-leave-title" aria-describedby="module-leave-text" className="pdf-dialog fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60">
      <div className="max-w-sm w-full p-6 space-y-4">
        <h3 id="module-leave-title">Modifiche al modulo non confermate</h3>
        <p id="module-leave-text">{canSave
          ? 'Vuoi salvare il modulo nel preventivo prima di proseguire?'
          : 'Inserisci un titolo per salvare il modulo, oppure scarta le modifiche.'}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="action" disabled={!canSave} onClick={onSave}>Salva</button>
          <button type="button" className="quiet" onClick={onDiscard}>Scarta</button>
          <button type="button" ref={continueRef} className="quiet" onClick={onContinue}>Continua a modificare</button>
        </div>
      </div>
    </div>
  );
};

export default ModuleLeaveDialog;
