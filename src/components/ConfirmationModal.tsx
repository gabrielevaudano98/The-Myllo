import React from 'react';
import { Button, Dialog } from '../../components/ui';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  isDanger?: boolean;
  /** Objects affected (e.g. the quotes deleted with a customer). */
  details?: string[];
  /** A safer path offered beside the destructive action. */
  alternative?: { label: string; onSelect: () => void };
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation on the shared Dialog primitive (#36): focus starts on the least destructive action. */
export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen, title, message, confirmLabel = 'Conferma', isDanger = false, details, alternative, onConfirm, onCancel,
}) => (
  <Dialog open={isOpen} onClose={onCancel} title={title} description={message} role="alertdialog" hideCloseButton
    footer={<>
      <Button variant="outline" data-autofocus onClick={onCancel}>Annulla</Button>
      {alternative && <Button variant="outline" onClick={alternative.onSelect}>{alternative.label}</Button>}
      <Button variant={isDanger ? 'danger-solid' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button>
    </>}>
    {details && details.length > 0 && <ul className="m-0 grid list-disc gap-1 pl-5 text-sm" data-testid="confirm-details">
      {details.map((line, i) => <li key={i} className="break-words">{line}</li>)}
    </ul>}
  </Dialog>
);
