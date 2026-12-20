import '../styles/pdf-dialogs.css';
import React, { useRef } from 'react';
import { Send } from 'lucide-react';
import { Button, Dialog, InlineStatus } from '../../components/ui';
import { mb } from '../domain/emailAttachment';

interface Props {
  originalBase64Length: number;
  base64Length: number;
  imageCount: number;
  previewUrl: string;
  recipient?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation before sending an optimized copy (#116). The original PDF is never changed. */
export const LightCopyDialog: React.FC<Props> = ({ originalBase64Length, base64Length, imageCount, previewUrl, recipient, busy, onConfirm, onCancel }) => {
  // Focus starts on the least consequential action, once per opening.
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onClose={onCancel} dismissible={!busy} initialFocus={cancelRef} size="wide" className="pdf-light-dialog"
      title="Copia leggera per email"
      description={recipient ? `Destinatario: ${recipient}` : undefined}
      footer={<>
        <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={busy}>Annulla</Button>
        <Button onClick={onConfirm} loading={busy} iconStart={busy ? undefined : <Send size={18} aria-hidden="true" />}>Invia la copia leggera</Button>
      </>}>
      <InlineStatus tone="info" title={`${mb(originalBase64Length)} → ${mb(base64Length)}`}>
        Il PDF originale supera il limite dell’email. Per l’invio uso una copia con immagini ridimensionate e ricompresse
        ({imageCount === 1 ? '1 immagine inclusa' : `${imageCount} immagini incluse`}). Nessuna immagine è stata rimossa e il PDF originale resta invariato.
      </InlineStatus>
      <div className="pdf-preview__frame pdf-light-dialog__frame" data-state="ready">
        <iframe title="Anteprima copia leggera" src={previewUrl} tabIndex={-1} />
      </div>
    </Dialog>
  );
};
export default LightCopyDialog;
