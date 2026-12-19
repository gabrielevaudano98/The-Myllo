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
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  isOpen,
  pdfDoc,
  fileName,
  onClose,
  clientEmail,
  onSendEmail,
  isSending = false,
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
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Anteprima preventivo" className="pdf-dialog fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl h-[90vh] overflow-hidden flex flex-col border border-slate-700">
          
          {/* Header / Controls */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 justify-between items-center flex-shrink-0">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Anteprima</h3>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={handlePrint} className="p-2 min-h-[44px] min-w-[44px]" aria-label="Stampa">
                <Printer size={16} /> <span>Apri per stampare</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => void onSendEmail?.()}
                className="p-2 min-h-[44px] min-w-[44px]"
                aria-label={clientEmail ? `Invia preventivo a ${clientEmail}` : 'Aggiungi email al cliente per inviare'}
                title={clientEmail || 'Email cliente non impostata'}
                disabled={!clientEmail || isSending || !onSendEmail}
              >
                <Mail size={16} /> <span>{isSending ? 'Invio…' : 'Invia email'}</span>
              </Button>
              <Button onClick={handleDownload} className="p-2 min-h-[44px] min-w-[44px]" aria-label="Scarica">
                <Download size={16} /> <span>Scarica</span>
              </Button>
              <button 
                ref={closeRef}
                onClick={onClose} 
                className="w-10 h-10 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors ml-2"
                aria-label="Chiudi anteprima"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {onSendEmail && <div role="status" className="px-4 py-2 text-sm break-all">
            {clientEmail ? (isSending ? 'Invio in corso…' : 'Destinatario · ' + clientEmail)
              : 'Per inviare il PDF, aggiungi un indirizzo email nella scheda cliente.'}
          </div>}
          {error && <p role="alert" className="px-4 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
          {pdfUrl && <p className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300">Se l’anteprima non è visibile, <a className="underline" href={pdfUrl} target="_blank" rel="noopener noreferrer">apri il PDF in una nuova scheda</a> oppure scaricalo.</p>}
          <div className="flex-1 min-h-0 bg-slate-100 dark:bg-slate-950">
            {pdfUrl ? (
              <iframe 
                src={pdfUrl} 
                title="Anteprima preventivo" 
                className="w-full h-full border-none"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-500">{error ? 'Anteprima non disponibile.' : 'Caricamento PDF...'}</div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
};