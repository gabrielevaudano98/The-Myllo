import React, { useRef } from 'react';
import { Button, Dialog } from '../../components/ui';

interface Props {
  isOpen: boolean;
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onContinue: () => void;
}

/** Asked before leaving the texts step with unconfirmed changes (#88). */
export const ModuleLeaveDialog: React.FC<Props> = ({ isOpen, canSave, onSave, onDiscard, onContinue }) => {
  const continueRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={isOpen} onClose={onContinue} role="alertdialog" hideCloseButton initialFocus={continueRef}
      title="Testo non confermato"
      description={canSave
        ? 'Vuoi salvarlo nel preventivo prima di proseguire?'
        : 'Scrivi un titolo per salvarlo, oppure scarta le modifiche.'}
      footer={<>
        <Button variant="ghost" onClick={onDiscard}>Scarta</Button>
        <Button variant="ghost" ref={continueRef} onClick={onContinue}>Continua a modificare</Button>
        <Button variant="primary" disabled={!canSave} onClick={onSave}>Salva testo</Button>
      </>} />
  );
};

export default ModuleLeaveDialog;
