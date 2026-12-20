import React, { useRef } from 'react';
import { Button, Dialog } from '../../components/ui';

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
  return (
    <Dialog open={isOpen} onClose={onContinue} role="alertdialog" hideCloseButton initialFocus={continueRef}
      title="Modifiche al modulo non confermate"
      description={canSave
        ? 'Vuoi salvare il modulo nel preventivo prima di proseguire?'
        : 'Inserisci un titolo per salvare il modulo, oppure scarta le modifiche.'}
      footer={<>
        <Button variant="ghost" onClick={onDiscard}>Scarta</Button>
        <Button variant="ghost" ref={continueRef} onClick={onContinue}>Continua a modificare</Button>
        <Button variant="primary" disabled={!canSave} onClick={onSave}>Salva</Button>
      </>} />
  );
};

export default ModuleLeaveDialog;
