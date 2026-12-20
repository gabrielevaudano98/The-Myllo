import '../src/styles/pdf-dialogs.css';
import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Printer, Mail } from 'lucide-react';
import { Button } from './Button';
import Portal from './Portal';
import { isValidEmail, normalizeEmail } from '../src/domain/deliveryChecks';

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
  /** Short description of what the QR code opens (or that it is excluded), shown before export. */
  qrNote?: string;
  /** Saves only the client's email; returns false (or throws) on failure. Never sends anything. */
  onSaveEmail?: (email: string) => boolean | void | Promise<boolean | void>;
  /** Another dialog is stacked on top: this one stops handling keys and leaves the accessibility tree. */
  suspended?: boolean;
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
  qrNote,
  onSaveEmail,
  suspended = false,
}) => {
  const suspendedRef = useRef(suspended);
  suspendedRef.current = suspended;
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [addingEmail, setAddingEmail] = useState(false);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSaved, setEmailSaved] = useState('');
  const addingRef = useRef(false);
  addingRef.current = addingEmail;
  const cancelEmailRef = useRef<() => void>(() => {});
  const emailInputRef = useRef<HTMLInputElement>(null);
  const addEmailRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let url: string | null = null;
    if (isOpen && pdfDoc) {
      // Convert jsPDF object to Blob URL for iframe display
      try {
        url = pdfDoc.output('bloburl');
        setPdfUrl(url);
        setError('');
        setNotice('');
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
      if (suspendedRef.current) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        // Escape first cancels the email form and returns to the same preview.
        if (addingRef.current) { cancelEmailRef.current(); return; }
        onCloseRef.current(); return;
      }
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

  useEffect(() => {
    if (!isOpen) { setAddingEmail(false); setEmailDraft(''); setEmailError(''); setEmailSaved(''); }
  }, [isOpen]);
  useEffect(() => { if (addingEmail) emailInputRef.current?.focus(); }, [addingEmail]);
  const savedStatusRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (emailSaved) savedStatusRef.current?.focus(); }, [emailSaved]);

  const cancelEmail = () => {
    if (emailSaving) return;
    setAddingEmail(false); setEmailDraft(''); setEmailError('');
    requestAnimationFrame(() => addEmailRef.current?.focus());
  };
  cancelEmailRef.current = cancelEmail;

  const saveEmail = async () => {
    if (!onSaveEmail || emailSaving) return;
    const email = normalizeEmail(emailDraft);
    if (!isValidEmail(email)) {
      setEmailError('Indirizzo email non valido. Controlla di avere scritto nome@dominio.it.');
      emailInputRef.current?.focus();
      return;
    }
    setEmailSaving(true);
    setEmailError('');
    try {
      const saved = await onSaveEmail(email);
      if (saved === false) throw new Error('save');
      setAddingEmail(false); setEmailDraft('');
      setEmailSaved(navigator.onLine ? 'Email del cliente salvata.' : 'Email salvata sul dispositivo: verrà sincronizzata alla riconnessione. Per inviare il PDF serve Internet.');
    } catch {
      setEmailError('Non è stato possibile salvare l’email. Riprova: il PDF e le sue opzioni non sono cambiati.');
    } finally {
      setEmailSaving(false);
    }
  };

  if (!isOpen) return null;

  const handleDownload = () => {
    if (pdfDoc) {
      try { pdfDoc.save(fileName); } catch { setError('Impossibile scaricare il PDF. Riprova.'); }
    }
  };

  // Opens the PDF in a new tab. A blocked popup (null) is reported, never silent.
  const openPdfTab = () => {
    if (!pdfUrl) { setError('Il PDF non è disponibile. Usa Scarica oppure torna al preventivo.'); return; }
    let opened: Window | null = null;
    try { opened = window.open(pdfUrl, '_blank'); } catch { opened = null; }
    if (!opened) setNotice('Il browser ha bloccato l’apertura del PDF. Usa Scarica per salvarlo sul telefono.');
    else { setNotice(''); try { opened.opener = null; } catch { /* cross-origin */ } }
  };

  return (
    <Portal>
      <div ref={dialogRef} {...(suspended ? { inert: true } as object : {})} aria-hidden={suspended || undefined} role="dialog" aria-modal={suspended ? undefined : true} aria-label="Anteprima preventivo" className="pdf-dialog pdf-preview">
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
              <Button variant="secondary" onClick={openPdfTab} aria-describedby="pdf-print-hint">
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
            {clientEmail ? (isSending ? 'Invio in corso…' : 'Destinatario · ' + clientEmail + ' (confermato). Nulla viene inviato finché non premi «Invia email».')
              : 'Per inviare il PDF, aggiungi un indirizzo email nella scheda cliente.'}
            {!clientEmail && onSaveEmail && !addingEmail && <>{' '}<button type="button" ref={addEmailRef} className="quiet" onClick={() => { setAddingEmail(true); setEmailSaved(''); }}>Aggiungi email</button></>}
          </div>}
          {emailSaved && <div role="status" ref={savedStatusRef} tabIndex={-1} className="pdf-preview-status">{emailSaved}</div>}
          {addingEmail && onSaveEmail && <form className="pdf-preview-status" noValidate onSubmit={event => { event.preventDefault(); void saveEmail(); }}>
            <label htmlFor="pdf-client-email">Email del cliente</label>{' '}
            <input id="pdf-client-email" ref={emailInputRef} type="email" inputMode="email" autoComplete="off" value={emailDraft}
              aria-invalid={Boolean(emailError)} aria-describedby={emailError ? 'pdf-client-email-error' : undefined}
              disabled={emailSaving} onChange={event => { setEmailDraft(event.target.value); setEmailError(''); }} />{' '}
            <Button type="submit" disabled={emailSaving}>{emailSaving ? 'Salvataggio…' : 'Salva email'}</Button>{' '}
            <button type="button" className="quiet" onClick={cancelEmail} disabled={emailSaving}>Annulla</button>
            <p className="pdf-preview-fallback">Modifica solo il contatto del cliente: non invia il PDF.</p>
            {emailError && <p id="pdf-client-email-error" role="alert" className="pdf-preview-error">{emailError}</p>}
          </form>}
          {onCompleteProfile && profileMissing.length > 0 && <div role="status" className="pdf-preview-status">
            Profilo aziendale incompleto ({profileMissing.join(', ')}). <button type="button" className="quiet" onClick={onCompleteProfile}>Completa profilo</button>
          </div>}
          {error && <p role="alert" className="pdf-preview-error">{error}</p>}
          {qrNote && <div role="status" data-testid="pdf-qr-note" className="pdf-preview-status">{qrNote}</div>}
          {notice && <p role="alert" className="pdf-preview-error">{notice}</p>}
          <p id="pdf-print-hint" className="pdf-preview-fallback">
            «Apri per stampare» apre il PDF in una nuova scheda: poi usa Stampa del visualizzatore. Non avvia la stampa e non invia nulla.
          </p>
          {pdfUrl
            ? <p className="pdf-preview-fallback">Se l’anteprima non è visibile, <a href={pdfUrl} target="_blank" rel="noopener noreferrer" onClick={event => { event.preventDefault(); openPdfTab(); }}>apri il PDF in una nuova scheda</a> oppure usa Scarica.</p>
            : <p className="pdf-preview-fallback">Anteprima non disponibile. <button type="button" className="quiet" onClick={onClose}>Torna al preventivo</button>: il preventivo resta modificabile.</p>}

          <div className="pdf-preview-frame">
            {pdfUrl ? (
              <iframe
                src={pdfUrl}
                title="Anteprima preventivo"
                tabIndex={-1}
                ref={frame => { if (frame && !frame.dataset.errorBound) { frame.dataset.errorBound = '1'; frame.addEventListener('error', () => setNotice('Il browser non riesce a mostrare il PDF qui. Usa «apri il PDF in una nuova scheda» o Scarica.')); } }}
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