import '../styles/pdf-dialogs.css';
import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Mail, Palette, Printer, Share2, SlidersHorizontal } from 'lucide-react';
import { Button, Dialog, InlineStatus, Skeleton, TextField } from '../../components/ui';
import { isValidEmail, normalizeEmail } from '../domain/deliveryChecks';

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
  /** Another dialog is stacked on top. The native modal stack already makes this one inert. */
  suspended?: boolean;
  /** The document is still being generated: the dialog shows a placeholder and no actions. */
  loading?: boolean;
  /** Generation failed: shown with a retry action when `onRetry` is set. */
  generationError?: string;
  onRetry?: () => void;
  /** Opened from the email channel: sending is the main action, downloading the second one. */
  sendFirst?: boolean;
  /** The PDF was saved or handed to another app: the caller may ask whether it was sent. */
  onExported?: () => void;
  /** «Opzioni PDF»: language, details and photos of this document. */
  onChangeOptions?: () => void;
  /** «Cambia aspetto»: look of the PDF, in Settings. Hidden until the caller provides the route. */
  onChangeAppearance?: () => void;
  /** What to know about this document, e.g. that it was rebuilt and is not the file that was sent. */
  documentNotice?: string;
}

type ShareNavigator = Navigator & { canShare?: (data: { files: File[] }) => boolean };

/** Web Share with files (Android/iOS share sheet: WhatsApp, Mail, Drive…). Feature-detected, never assumed. */
function canShareFiles(): boolean {
  try {
    const nav = navigator as ShareNavigator;
    if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function' || typeof File === 'undefined') return false;
    return nav.canShare({ files: [new File([new Blob(['%PDF-'], { type: 'application/pdf' })], 'preventivo.pdf', { type: 'application/pdf' })] });
  } catch { return false; }
}

const pageCount = (doc: any): number | null => {
  try { const pages = doc?.getNumberOfPages?.(); return Number.isFinite(pages) ? pages : null; } catch { return null; }
};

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
  loading = false,
  generationError,
  onRetry,
  sendFirst = false,
  onExported,
  onChangeOptions,
  onChangeAppearance,
  documentNotice,
}) => {
  const [error, setError] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [addingEmail, setAddingEmail] = useState(false);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSaved, setEmailSaved] = useState('');
  const [shareable] = useState(canShareFiles);
  const [sharing, setSharing] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const addEmailRef = useRef<HTMLButtonElement>(null);
  const savedStatusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let url: string | null = null;
    setFrameReady(false);
    if (isOpen && pdfDoc) {
      // The jsPDF document becomes a blob URL for the embedded viewer and the new-tab fallback.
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
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [isOpen, pdfDoc]);

  // Some embedded viewers never fire `load` for blob PDFs: never leave the placeholder over a rendered document.
  useEffect(() => {
    if (!pdfUrl || frameReady) return;
    const timer = window.setTimeout(() => setFrameReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, [pdfUrl, frameReady]);

  useEffect(() => {
    if (!isOpen) { setAddingEmail(false); setEmailDraft(''); setEmailError(''); setEmailSaved(''); }
  }, [isOpen]);
  useEffect(() => { if (addingEmail) emailInputRef.current?.focus(); }, [addingEmail]);
  useEffect(() => { if (emailSaved) savedStatusRef.current?.focus(); }, [emailSaved]);

  const cancelEmail = () => {
    if (emailSaving) return;
    setAddingEmail(false); setEmailDraft(''); setEmailError('');
    requestAnimationFrame(() => addEmailRef.current?.focus());
  };

  // Escape (and the close button) first leave the email form and return to the same preview.
  const requestClose = () => {
    if (addingEmail) { cancelEmail(); return; }
    onClose();
  };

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

  const handleDownload = () => {
    if (!pdfDoc) return;
    try { pdfDoc.save(fileName); setError(''); onExported?.(); } catch { setError('Impossibile scaricare il PDF. Riprova.'); }
  };

  // Opens the PDF in a new tab. A blocked popup (null) is reported, never silent.
  const openPdfTab = () => {
    if (!pdfUrl) { setError('Il PDF non è disponibile. Usa Scarica PDF oppure torna al preventivo.'); return; }
    let opened: Window | null = null;
    try { opened = window.open(pdfUrl, '_blank'); } catch { opened = null; }
    if (!opened) setNotice('Il browser ha bloccato l’apertura del PDF. Usa Scarica PDF per salvarlo sul telefono.');
    else { setNotice(''); try { opened.opener = null; } catch { /* cross-origin */ } }
  };

  const share = async () => {
    if (!pdfDoc || sharing) return;
    setSharing(true);
    try {
      const blob: Blob = pdfDoc.output('blob');
      const file = new File([blob], fileName, { type: 'application/pdf' });
      await (navigator as ShareNavigator).share({ files: [file], title: fileName.replace(/\.pdf$/i, '') } as ShareData);
      setNotice('');
      onExported?.();
    } catch (cause) {
      // Closing the share sheet is a choice, not an error.
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setNotice('Non riesco ad aprire la condivisione. Usa Scarica PDF e allega il file.');
    } finally {
      setSharing(false);
    }
  };

  const ready = Boolean(pdfDoc) && !loading;
  const pages = ready ? pageCount(pdfDoc) : null;
  const description = loading ? 'Sto preparando il documento…'
    : ready ? [fileName, pages ? (pages === 1 ? '1 pagina' : `${pages} pagine`) : null].filter(Boolean).join(' · ')
    : undefined;

  return (
    <Dialog open={isOpen} onClose={requestClose} title="Anteprima preventivo" description={description}
      size="wide" closeLabel="Chiudi anteprima" className={`pdf-preview-dialog${suspended ? ' is-suspended' : ''}`}>
      <div className="pdf-preview">
        <div className="pdf-preview__actions" role="group" aria-label="Azioni sul PDF">
          <Button variant={sendFirst && onSendEmail ? 'secondary' : 'primary'} onClick={handleDownload} disabled={!ready} iconStart={<Download size={18} aria-hidden="true" />} className="pdf-preview__primary">
            <span>Scarica PDF</span>
          </Button>
          {onSendEmail && <Button variant={sendFirst ? 'primary' : 'secondary'} onClick={() => void onSendEmail()} loading={isSending}
            aria-describedby="pdf-delivery-recipient" disabled={!ready || !clientEmail}
            iconStart={isSending ? undefined : <Mail size={18} aria-hidden="true" />}>
            <span>{isSending ? 'Invio…' : 'Invia email'}</span>
          </Button>}
          {shareable && <Button variant="secondary" onClick={() => void share()} loading={sharing} disabled={!ready}
            iconStart={sharing ? undefined : <Share2 size={18} aria-hidden="true" />}>
            <span>Condividi</span>
          </Button>}
          <Button variant="outline" onClick={openPdfTab} disabled={!ready} aria-describedby="pdf-print-hint"
            iconStart={<Printer size={18} aria-hidden="true" />}>
            <span>Stampa</span>
          </Button>
          {onChangeOptions && <Button variant="ghost" onClick={onChangeOptions} disabled={!ready || isSending}
            iconStart={<SlidersHorizontal size={18} aria-hidden="true" />}><span>Opzioni PDF</span></Button>}
          {onChangeAppearance && <Button variant="ghost" onClick={onChangeAppearance} disabled={!ready || isSending}
            iconStart={<Palette size={18} aria-hidden="true" />}><span>Cambia aspetto</span></Button>}
        </div>
        <p id="pdf-print-hint" className="sr-only">«Stampa» apre il PDF in una nuova scheda: poi usa Stampa del visualizzatore. Non avvia la stampa e non invia nulla.</p>

        <div className="pdf-preview__notes">
          {onSendEmail && ready && <InlineStatus id="pdf-delivery-recipient" tone={clientEmail ? 'info' : 'warning'} className="pdf-preview__recipient"
            action={!clientEmail && onSaveEmail && !addingEmail
              ? <Button ref={addEmailRef} variant="outline" onClick={() => { setAddingEmail(true); setEmailSaved(''); }}>Aggiungi email</Button>
              : undefined}>
            {clientEmail
              ? (isSending ? 'Invio in corso…' : <>Destinatario: {clientEmail}. L’email parte quando premi «Invia email».</>)
              : 'Per inviare il PDF, aggiungi un indirizzo email del cliente.'}
          </InlineStatus>}
          {emailSaved && <div ref={savedStatusRef} tabIndex={-1} className="pdf-preview__focus-target">
            <InlineStatus tone={navigator.onLine ? 'success' : 'offline'}>{emailSaved}</InlineStatus>
          </div>}
          {addingEmail && onSaveEmail && <form className="pdf-preview__email" noValidate onSubmit={event => { event.preventDefault(); void saveEmail(); }}>
            <TextField ref={emailInputRef} id="pdf-client-email" label="Email del cliente" hint="Modifica solo il contatto del cliente: non invia il PDF"
              type="email" inputMode="email" autoComplete="off" spellCheck={false} value={emailDraft}
              aria-invalid={Boolean(emailError) || undefined}
              aria-describedby={['pdf-client-email-hint', emailError ? 'pdf-client-email-error' : ''].filter(Boolean).join(' ')}
              disabled={emailSaving} onChange={event => { setEmailDraft(event.target.value); setEmailError(''); }} />
            {emailError && <p id="pdf-client-email-error" role="alert" className="ui-field__error"><AlertCircle aria-hidden="true" size={16} /><span>{emailError}</span></p>}
            <div className="pdf-preview__email-actions">
              <Button variant="ghost" onClick={cancelEmail} disabled={emailSaving}>Annulla</Button>
              <Button type="submit" loading={emailSaving}>{emailSaving ? 'Salvataggio…' : 'Salva email'}</Button>
            </div>
          </form>}
          {onCompleteProfile && profileMissing.length > 0 && <InlineStatus tone="warning" live="off"
            action={<Button variant="outline" onClick={onCompleteProfile}>Completa profilo</Button>}>
            Sul PDF mancano dati della tua impresa: {profileMissing.join(', ')}.
          </InlineStatus>}
          {qrNote && <p data-testid="pdf-qr-note" className="pdf-preview__meta">{qrNote}</p>}
          {generationError && <InlineStatus tone="danger" title="Il PDF non è stato creato"
            action={onRetry ? <Button variant="outline" onClick={onRetry}>Riprova</Button> : undefined}>{generationError}</InlineStatus>}
          {documentNotice && ready && <InlineStatus tone="warning">{documentNotice}</InlineStatus>}
          {error && <InlineStatus tone="danger">{error}</InlineStatus>}
          {notice && <InlineStatus tone="warning" live="assertive">{notice}</InlineStatus>}
        </div>

        <div className="pdf-preview__frame" data-state={pdfUrl ? (frameReady ? 'ready' : 'loading') : loading ? 'loading' : 'empty'}>
          {pdfUrl && <iframe
            src={pdfUrl}
            title="Anteprima preventivo"
            tabIndex={-1}
            onLoad={() => setFrameReady(true)}
            ref={frame => { if (frame && !frame.dataset.errorBound) { frame.dataset.errorBound = '1'; frame.addEventListener('error', () => setNotice('Il browser non riesce a mostrare il PDF qui. Usa «apri il PDF in una nuova scheda» o Scarica PDF.')); } }}
          />}
          {(!pdfUrl || !frameReady) && <div className="pdf-preview__placeholder" aria-hidden={pdfUrl ? true : undefined}>
            {(loading || pdfUrl) ? <div className="pdf-preview__sheet"><Skeleton lines={3} /><Skeleton lines={5} /><Skeleton lines={2} /></div>
              : <p>{error || generationError ? 'Anteprima non disponibile.' : 'Nessun documento da mostrare.'}</p>}
          </div>}
          {loading && !pdfUrl && <p className="sr-only" role="status">Preparazione del PDF in corso…</p>}
        </div>

        {pdfUrl
          ? <p className="pdf-preview__fallback">Anteprima vuota o tagliata sul telefono? <a href={pdfUrl} target="_blank" rel="noopener noreferrer" onClick={event => { event.preventDefault(); openPdfTab(); }}>apri il PDF in una nuova scheda</a> oppure usa Scarica PDF.</p>
          : !loading && <p className="pdf-preview__fallback">Il preventivo resta modificabile. <button type="button" className="pdf-preview__link" onClick={onClose}>Torna al preventivo</button></p>}
      </div>
    </Dialog>
  );
};

export default PdfViewerModal;
