import React, { useEffect, useState } from 'react';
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
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    if (isOpen && pdfDoc) {
      // Convert jsPDF object to Blob URL for iframe display
      url = pdfDoc.output('bloburl');
      setPdfUrl(url);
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

  if (!isOpen) return null;

  const handleDownload = () => {
    if (pdfDoc) {
      pdfDoc.save(fileName);
    }
  };

  const handlePrint = () => {
    if (pdfDoc) {
      // Use the blob URL for printing as well, opening it in a new window
      if (pdfUrl) window.open(pdfUrl, '_blank', 'noopener');
    }
  };

  return (
    <Portal>
      <div role="dialog" aria-modal="true" aria-label="Anteprima preventivo" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl h-[90vh] overflow-hidden flex flex-col animate-scale-in border border-slate-700">
          
          {/* Header / Controls */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 justify-between items-center flex-shrink-0">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Anteprima</h3>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={handlePrint} className="p-2" aria-label="Stampa">
                <Printer size={16} />
              </Button>
              <Button
                variant="secondary"
                onClick={() => void onSendEmail?.()}
                className="p-2"
                aria-label={clientEmail ? `Invia preventivo a ${clientEmail}` : 'Aggiungi email al cliente per inviare'}
                title={clientEmail || 'Email cliente non impostata'}
                disabled={!clientEmail || isSending || !onSendEmail}
              >
                <Mail size={16} />
              </Button>
              <Button onClick={handleDownload} className="p-2" aria-label="Scarica">
                <Download size={16} />
              </Button>
              <button 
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
          <div className="flex-1 bg-slate-100 dark:bg-slate-950">
            {pdfUrl ? (
              <iframe 
                src={pdfUrl} 
                title="Anteprima preventivo" 
                className="w-full h-full border-none"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-500">Caricamento PDF...</div>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
};