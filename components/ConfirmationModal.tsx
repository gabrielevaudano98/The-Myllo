import React from 'react';
import { Button } from './Button';
import { Dialog } from './ui/Dialog';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation on the shared Dialog primitive (#36): focus starts on the least destructive action. */
export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen, title, message, confirmLabel = 'Conferma', isDanger = false, onConfirm, onCancel,
}) => (
  <Dialog open={isOpen} onClose={onCancel} title={title} description={message} role="alertdialog" hideCloseButton
    footer={<>
      <Button variant="outline" data-autofocus onClick={onCancel}>Annulla</Button>
      <Button variant={isDanger ? 'danger-solid' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button>
    </>} />
);
