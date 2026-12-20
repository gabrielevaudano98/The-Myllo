import '../src/styles/pdf-dialogs.css';
import React, { useEffect, useRef } from 'react';
import { Button } from './Button';
import Portal from './Portal';
import { mb } from '../src/domain/emailAttachment';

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
  const cancelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.querySelector('button')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onCancel(); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [onCancel]);
  return (
    <Portal>
      <div role="dialog" aria-modal="true" aria-label="Copia leggera per email" className="pdf-dialog pdf-preview">
        <div className="pdf-preview-panel">
          <header className="pdf-preview-header">
            <h3>Copia leggera per email</h3>
          </header>
          <div role="status" className="pdf-preview-status">
            Il PDF originale pesa {mb(originalBase64Length)} e supera il limite dell’email. Per l’invio uso una copia con immagini ridimensionate e ricompresse:
            <strong> {mb(base64Length)}</strong>, {imageCount === 1 ? '1 immagine inclusa' : `${imageCount} immagini incluse`}. Nessuna immagine è stata rimossa e il PDF originale resta invariato{recipient ? `. Destinatario: ${recipient}` : ''}.
          </div>
          <iframe title="Anteprima copia leggera" src={previewUrl} className="pdf-preview-frame" style={{ width: '100%', minHeight: '50vh', border: 0 }} />
          <div ref={cancelRef} className="pdf-preview-actions" role="group" aria-label="Conferma invio copia leggera">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>Annulla</Button>
            <Button onClick={onConfirm} disabled={busy}>Invia la copia leggera</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};
export default LightCopyDialog;
