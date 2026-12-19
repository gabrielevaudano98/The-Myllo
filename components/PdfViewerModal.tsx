import '../src/styles/pdf-dialogs.css';
import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Printer, Mail } from 'lucide-react';
import { Button } from './Button';
import Portal from './Portal';

interface PdfViewerModalProps {
  isOpen: boolean;
  pdfDoc: any | null; // jsPDF object
  fileName: string;
  onClose: () => void;
  clientEmail?: string;
  onSendEmail?: () => void | Promise<void>;
  isSending?: boolean;
  /** Missing company data; shows a "Completa profilo" action when set with onCompleteProfile. */
  profileMissing?: string[];
  onCompleteProfile?: () => void;
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  isOpen,
  pdfDoc,
  fileName,
  onClose,
  clientEmail,
  onSendEmail,
  isSending = false,
  profileMissing = [],
  onCompleteProfile,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    if (isOpen && pdfDoc) {
      // Convert jsPDF object to Blob URL for iframe display
      try {
        url = pdfDoc.output('bloburl');
        setPdfUrl(url);
        setError('');
      } catch {
        setPdfUrl(null);
        setError('Impossibile caricare l’anteprima. Riprova.');
      }
    } else {
      setPdfUrl(null);
    }

    // Cleanup function to revoke the blob URL when the modal closes or component unmounts
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [isOpen, pdfDoc]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (!items.length) { event.preventDefault(); return; }
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && (index === items.length - 1 || index < 0)) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (pdfDoc) {
      try { pdfDoc.save(fileName); } catch { setError('Impossibile scaricare il PDF. Riprova.'); }
    }
  };

  const handlePrint = () => {
    if (pdfDoc) {
      // Use the blob URL for printing as well, opening it in a new window
      if (pdfUrl) {
        const link = document.createElement('a');
        link.href = pdfUrl; link.target = '_blank'; link.rel = 'noopener'; link.click();
      } else setError('Il PDF non è ancora disponibile.');
    }
  };

  return (
    <Portal>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Anteprima preventivo" className="pdf-dialog pdf-preview">
        <div className="pdf-preview-panel">
          <header className="pdf-preview-header">
            <h3>Anteprima</h3>
            <button type="button" ref={closeRef} onClick={onClose}
              className="pdf-preview-close" aria-label="Chiudi anteprima">
              <X size={20} aria-hidden="true" />
            </button>
            <div className="pdf-preview-actions" role="group" aria-label="Consegna preventivo">
              <Button onClick={handleDownload} className="pdf-preview-download">
                <Download size={18} aria-hidden="true" /><span>Scarica</span>
              </Button>
              <Button variant="secondary" onClick={handlePrint}>
                <Printer size={18} aria-hidden="true" /><span>Apri per stampare</span>
              </Button>
              <Button variant="secondary"
                onClick={() => void onSendEmail?.()}
                aria-describedby={onSendEmail ? 'pdf-delivery-recipient' : undefined}
                disabled={!clientEmail || isSending || !onSendEmail}>
                <Mail size={18} aria-hidden="true" /><span>{isSending ? 'Invio…' : 'Invia email'}</span>
              </Button>
            </div>
          </header>

          {onSendEmail && <div role="status" id="pdf-delivery-recipient" className="pdf-preview-status">
            {clientEmail ? (isSending ? 'Invio in corso…' : 'Destinatario · ' + clientEmail)
              : 'Per inviare il PDF, aggiungi un indirizzo email nella scheda cliente.'}
          </div>}
          {onCompleteProfile && profileMissing.length > 0 && <div role="status" className="pdf-preview-status">
            Profilo aziendale incompleto ({profileMissing.join(', ')}). <button type="button" className="quiet" onClick={onCompleteProfile}>Completa profilo</button>
          </div>}
          {error && <p role="alert" className="pdf-preview-error">{error}</p>}
          {pdfUrl && <p className="pdf-preview-fallback">Se l’anteprima non è visibile, <a href={pdfUrl} target="_blank" rel="noopener noreferrer">apri il PDF in una nuova scheda</a> oppure scaricalo.</p>}

          <div className="pdf-preview-frame">
            {pdfUrl ? (
              <iframe
                src={pdfUrl}
                title="Anteprima preventivo"
                tabIndex={-1}
              />
            ) : (
              <div>{error ? 'Anteprima non disponibile.' : 'Caricamento PDF...'}</div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
};