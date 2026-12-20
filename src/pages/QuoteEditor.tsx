import { resolvePdfLanguage } from '../domain/pdfLanguage';
import { useQuoteEmail } from '../hooks/useQuoteEmail';
import { totals, priced, money, requiresPricingReview, quoteLabel, discountError } from '../domain/quote';
import { emptyHistory, recordEdit, undo as undoStep, redo as redoStep, changeKey, canUndo, canRedo, type HistoryState } from '../domain/editHistory';
import { quotePricingIssue } from '../domain/roomLines';
import { createLatestWriter, reconcileIncoming, upsertRoom, type LatestWriter } from '../domain/quoteEditorState';
import { applyPhotoCommand, type PhotoCommand } from '../domain/photoCommands';
import { saveFailed, toSaveOutcome, type SaveOutcome } from '../domain/saveOutcome';
import { deliveryChecks, isValidEmail, normalizeEmail, type DeliveryIssue } from '../domain/deliveryChecks';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType } from '../../types';
import QuoteWizardStep1, { type ModuleEditingStatus, type QuoteWizardStep1Handle } from '../components/QuoteWizardStep1';
import { ModuleLeaveDialog } from '../components/ModuleLeaveDialog';
import { templatesForQuote } from '../domain/modules';
import { QuotePreview, QuoteSummary, QuoteDiscountField } from '../components/QuotePreview';
import { RoomForm } from '../../components/RoomForm';
import { ArrowRight, Download, Undo2, Redo2 } from 'lucide-react';
import { missingCompanyProfile } from '../domain/companyContact';
import { PdfViewerModal } from '../components/PdfViewerModal';
import { LightCopyDialog } from '../../components/LightCopyDialog';
import { resolveQrTarget } from '../domain/qrTarget';
import { LanguageSelectModal } from '../components/LanguageSelectModal';
import { canPrewarmPdf, preparePdfExport, loadPdfService, pdfPrepared } from '../services/pdfLoader';
import ExternalEditor from '../../components/ExternalEditor';
import GenericEditor from '../../components/GenericEditor';
import { relinkAreaItems } from '../domain/workItemUnit';
import { RenderingPhotosSection } from '../components/RenderingPhotosSection';
import '../styles/quote-editor.css';
import toast from 'react-hot-toast';

// What undo/redo restores: rows, quantities and prices. Sends and other documents are untouched.
type EditSnapshot = Pick<Quote, 'rooms' | 'workItems' | 'externalArea'>;
const snapshotOf = (quote: Quote): EditSnapshot => ({ rooms: quote.rooms, workItems: quote.workItems, externalArea: quote.externalArea });
const sameContent = (a: EditSnapshot, b: EditSnapshot) =>
  JSON.stringify([a.rooms, a.workItems, a.externalArea]) === JSON.stringify([b.rooms, b.workItems, b.externalArea]);

interface QuoteEditorProps {
  selectedQuote?: Quote | null;
  selectedClientInfo?: ClientInfo | null;
  companySettings: CompanySettings;
  editingRoomId?: string | null;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  /** Persists the full quote with the saved room and closes the form only after the local commit. */
  onSaveRoom: (quote: Quote) => SaveOutcome | boolean | Promise<SaveOutcome | boolean>;
  onCancelRoom: () => void;
  onBack: () => void;
  /** Name of the back destination (#41): «Preventivi», the client's name, «Home». */
  backLabel?: string;
  onCompleteProfile?: () => void;
  onUpdateQuote?: (updated: Quote) => void | boolean | Promise<void | boolean>;
  /** Persists a client edit (only the email is changed here). Must not navigate away. */
  onUpdateClient?: (info: ClientInfo) => void | boolean | Promise<void | boolean>;
  isRoomFormActive?: boolean;
}

// Keep the input as text so incomplete/invalid values never become zero silently.
// A deliberately emptied field represents no discount; accept either decimal separator.
function parseDiscountText(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!normalized) return 0;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

const formatDiscountText = (value: number | undefined) => String(value === undefined ? 0 : value).replace('.', ',');
const invalidDiscountText = 'Inserisci uno sconto valido in euro (es. 10,50).';
const validateDiscountText = (quote: Quote, text: string) => {
  const discount = parseDiscountText(text);
  return discount === null ? invalidDiscountText : discountError({ ...quote, discount });
};

export const QuoteEditor: React.FC<QuoteEditorProps> = ({
  selectedQuote, selectedClientInfo, companySettings, editingRoomId, onAddRoom, onEditRoom, onSaveRoom, onCancelRoom, onBack, backLabel = 'Cliente', onCompleteProfile, onUpdateQuote, onUpdateClient, isRoomFormActive = false
}) => {
  if (!selectedQuote || !selectedClientInfo) return null;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [localQuote, setLocalQuote] = useState<Quote>(selectedQuote);
  const latestQuote = useRef(selectedQuote);
  const [discountText, setDiscountText] = useState(() => formatDiscountText(selectedQuote.discount));
  const discountTextRef = useRef(discountText);
  const [moduleStatus, setModuleStatus] = useState<ModuleEditingStatus>({ editing: false, dirty: false, canSave: false });
  const editingModule = moduleStatus.editing;
  const step1Ref = useRef<QuoteWizardStep1Handle>(null);
  // Navigation requested while a module has unconfirmed changes: wait for Salva / Scarta / Continua.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const updateModuleStatus = useCallback((status: ModuleEditingStatus) => {
    setModuleStatus(previous => previous.editing === status.editing && previous.dirty === status.dirty && previous.canSave === status.canSave ? previous : status);
  }, []);
  // A legacy calculation can disagree by cents or reflect a historical bug.
  // Never update a previously saved amount without the professional's approval.
  const [storedAmount] = useState(selectedQuote.totalCost);
  const [needsPricingReview, setNeedsPricingReview] = useState(
    requiresPricingReview(selectedQuote),
  );
  const [reviewSaving, setReviewSaving] = useState(false);
  const reviewing = useRef(false);
  const [writeStatus, setWriteStatus] = useState<'ready' | 'saving' | 'failed'>('ready');
  // Single serialised writer: every write carries the editor's latest full quote.
  const persistQuote = useRef(onUpdateQuote);
  persistQuote.current = onUpdateQuote;
  const writerRef = useRef<LatestWriter<Quote> | null>(null);
  if (!writerRef.current) writerRef.current = createLatestWriter<Quote>(quote => persistQuote.current?.(quote), setWriteStatus);
  const writer = writerRef.current;
  const generatingPdf = useRef(false);
  const pdfAbort = useRef<AbortController | null>(null);
  const translationCache = useRef(new Map<string, string>());
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isLangModalOpen, setIsLangModalOpen] = useState(false);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const pdfImageCount = useRef(0);
  const [qrNote, setQrNote] = useState('');
  const [pdfName, setPdfName] = useState('');
  const [pdfDelivery, setPdfDelivery] = useState<{ quote: Quote; client: ClientInfo } | null>(null);
  // Email entered from the summary or the preview; the stored client is the source after saving.
  const [clientEmail, setClientEmail] = useState(selectedClientInfo.email);
  useEffect(() => setClientEmail(selectedClientInfo.email), [selectedClientInfo.email]);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailDraftError, setEmailDraftError] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  // Set by "Vai al campo": shows a way back to the summary after the correction.
  const [returnToSummary, setReturnToSummary] = useState(false);
  // Options of the last generation, so the email can rebuild an optimized copy without touching pdfDoc.
  const lastPdfRun = useRef<{ lang: string; options: Record<string, unknown>; quote: Quote; client: ClientInfo } | null>(null);
  const { handleSendEmail, isSendingEmail, lightCopyOffer, confirmLightCopy, dismissLightCopy } = useQuoteEmail(
    pdfDoc, pdfName, pdfDelivery?.client || selectedClientInfo, pdfDelivery?.quote || localQuote,
    { originalImageCount: pdfDoc ? pdfImageCount.current : 0, build: async tier => {
      const run = lastPdfRun.current;
      if (!run) throw new Error('Rigenera il PDF prima di inviare.');
      const { generatePDF, getEmbeddedPdfImageCount } = await loadPdfService();
      const doc = await generatePDF(run.quote, run.client, companySettings, {
        ...run.options, translationCache: translationCache.current, imageOptimization: { maxDimension: tier.maxDimension, quality: tier.quality },
      } as never);
      return { doc, imageCount: getEmbeddedPdfImageCount(doc) };
    } });

  const history = useRef<HistoryState<EditSnapshot>>(emptyHistory());
  const historyQuoteId = useRef(selectedQuote.id);
  const [historyFlags, setHistoryFlags] = useState({ undo: false, redo: false });
  const syncHistoryFlags = () => setHistoryFlags(previous => {
    const flags = { undo: canUndo(history.current), redo: canRedo(history.current) };
    return previous.undo === flags.undo && previous.redo === flags.redo ? previous : flags;
  });
  const resetHistory = () => { history.current = emptyHistory(); syncHistoryFlags(); };

  // Incoming stored copies (own acknowledgements, sync) never roll back unsaved local edits.
  useEffect(() => {
    if (historyQuoteId.current !== selectedQuote.id) {
      historyQuoteId.current = selectedQuote.id;
      resetHistory();
    } else if (!writer.unsaved && !sameContent(snapshotOf(selectedQuote), snapshotOf(latestQuote.current))) {
      // Conflict or remote replacement: older snapshots no longer describe this document.
      resetHistory();
    }
    // Local edits not yet stored (queued, in flight or failed) win over any incoming copy.
    const keepLocal = writer.unsaved || editingModule || reviewSaving || needsPricingReview;
    const next = reconcileIncoming(latestQuote.current, selectedQuote, keepLocal);
    // Keep what the user typed through our own save acknowledgements and unrelated room updates.
    // Only replace the display for a genuinely different incoming discount, not an incomplete edit.
    if (!Object.is(next.discount, latestQuote.current.discount) && parseDiscountText(discountTextRef.current) !== null) {
      discountTextRef.current = formatDiscountText(next.discount);
      setDiscountText(discountTextRef.current);
    }
    latestQuote.current = next;
    setLocalQuote(next);
  }, [selectedQuote]);

  useEffect(() => {
    if (!editingModule && writeStatus === 'ready' && !reviewSaving && parseDiscountText(discountText) !== null) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [editingModule, writeStatus, reviewSaving, discountText]);

  const { totalCost } = totals(localQuote);
  const discountValidationError = validateDiscountText(localQuote, discountText);
  const updateQuoteData = useCallback((patch: Partial<Quote>, fromHistory = false) => {
    if (!fromHistory && ('rooms' in patch || 'workItems' in patch || 'externalArea' in patch)) {
      const before = snapshotOf(latestQuote.current);
      const changed = ('rooms' in patch && patch.rooms !== before.rooms) || ('workItems' in patch && patch.workItems !== before.workItems)
        || ('externalArea' in patch && patch.externalArea !== before.externalArea);
      if (changed) {
        const key = changeKey(before.workItems as any, patch.workItems as any) ?? changeKey(before.rooms as any, patch.rooms as any);
        history.current = recordEdit(history.current, before, key, Date.now());
        syncHistoryFlags();
      }
    }
    const next = priced({ ...latestQuote.current, ...patch });
    latestQuote.current = next;
    setLocalQuote(next);
    void writer.write(next);
  }, [writer]);

  const applyHistory = useCallback((direction: 'undo' | 'redo') => {
    if (writeStatus !== 'ready' || editingModule || reviewing.current) return;
    const current = snapshotOf(latestQuote.current);
    const step = (direction === 'undo' ? undoStep : redoStep)(history.current, current);
    if (!step) return;
    history.current = step.state;
    syncHistoryFlags();
    updateQuoteData(step.snapshot, true);
  }, [writeStatus, editingModule, updateQuoteData]);
  // The room is merged into the editor's current quote (never an older App copy) and goes
  // through the same writer, so it cannot overtake or overwrite other pending edits.
  const saveRoom = useCallback(async (room: CalculatedRoom): Promise<SaveOutcome> => {
    await writer.idle();
    // Applied to the editor before writing, so any edit made while this write is queued or in
    // flight builds on a quote that already contains the room: a newer write that supersedes
    // this one therefore persists the room too, and can never drop it from disk.
    const next = upsertRoom(latestQuote.current, room);
    latestQuote.current = next;
    setLocalQuote(next);
    let outcome: SaveOutcome | null = null;
    const ok = await writer.write(next, async quote => {
      outcome = toSaveOutcome(await onSaveRoom(quote), navigator.onLine);
      return outcome.ok;
    });
    const own = outcome as SaveOutcome | null;
    if (!ok) return own && !own.ok ? own : saveFailed();
    // Superseded before its own commit ran: the newer write (which includes the room) succeeded.
    return own ?? toSaveOutcome(true, navigator.onLine);
  }, [writer, onSaveRoom]);

  const applyPhotos = useCallback((command: PhotoCommand, removed: ReadonlySet<string>) => {
    const current = latestQuote.current.renderingPhotos ?? [];
    const renderingPhotos = applyPhotoCommand(current, command, removed);
    if (renderingPhotos !== current) updateQuoteData({ renderingPhotos });
  }, [updateQuoteData]);

  const applyHistoryRef = useRef(applyHistory);
  applyHistoryRef.current = applyHistory;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const direction = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && !event.shiftKey ? 'redo' : null;
      if (!direction) return;
      const target = event.target as HTMLElement | null;
      // Text fields keep their own native undo.
      if (target && (target.isContentEditable || target.closest?.('textarea, select, input:not([type=button]):not([type=checkbox]):not([type=radio]):not([type=submit])'))) return;
      event.preventDefault();
      applyHistoryRef.current(direction);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateDiscountText = (text: string) => {
    discountTextRef.current = text;
    setDiscountText(text);
    const discount = parseDiscountText(text);
    if (discount === null) return;
    if (needsPricingReview) {
      // Editing a historical quote during the review is a local proposal, not a save.
      const next = priced({ ...latestQuote.current, discount });
      latestQuote.current = next;
      setLocalQuote(next);
    } else updateQuoteData({ discount });
  };

  useEffect(() => {
    if (!discountValidationError) return;
    setIsLangModalOpen(false);
    setIsPdfModalOpen(false);
  }, [discountValidationError]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let disposed = false;
    const schedule = () => {
      if (!canPrewarmPdf(navigator) || pdfPrepared()) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!disposed) void preparePdfExport().catch(() => { /* explicit export will report errors */ });
      }, 1100);
    };
    schedule();
    window.addEventListener('online', schedule);
    return () => { disposed = true; clearTimeout(timer); window.removeEventListener('online', schedule); };
  }, []);

  const handleGeneratePdf = async (selectedLang: string, options: { hideFooter: boolean, showDetails: boolean, showImages: boolean, excludeQr: boolean, imageSelection?: import('../domain/pdfImages').PdfImageSelection }) => {
    if (generatingPdf.current || writeStatus !== 'ready' || editingModule || needsPricingReview ||
        validateDiscountText(latestQuote.current, discountTextRef.current)) return;
    const pricingIssue = quotePricingIssue(latestQuote.current);
    if (pricingIssue) {
      toast.error(`${pricingIssue} Completa l’ambiente prima di creare il PDF.`, { duration: 7000 });
      return;
    }
    const quoteSnapshot = { ...latestQuote.current, totalCost: totals(latestQuote.current).totalCost, pdfLanguage: selectedLang };
    const clientSnapshot = { ...selectedClientInfo };
    const version = writer.version;
    generatingPdf.current = true;
    setPdfGenerating(true);
    setIsLangModalOpen(false);
    const controller = new AbortController();
    pdfAbort.current = controller;
    const showProgress = (label: string) => toast.custom(
      <div role="status" className="flex items-center gap-3 rounded-lg bg-white px-4 py-3 shadow-lg">
        <span>{label}</span>
        <button type="button" className="quiet" onClick={() => controller.abort()}>Annulla</button>
      </div>, { id: loadingToast, duration: Infinity });
    const loadingToast = 'pdf-generation';
    showProgress(pdfPrepared() ? 'Generazione PDF…' : 'Preparazione del PDF…');
    
    try {
      await preparePdfExport();
      const { generatePDF, getSkippedPdfImages, getUntranslatedBlocks, getEmbeddedPdfImageCount } = await loadPdfService();
      const doc = await generatePDF(quoteSnapshot, clientSnapshot, companySettings, {
        ...options, signal: controller.signal, translationCache: translationCache.current,
        onProgress: ({ completed, total }) => showProgress(`Traduzione ${completed}/${total}…`),
      });
      if (version !== writer.version || validateDiscountText(latestQuote.current, discountTextRef.current)) {
        toast.error('Gli importi sono cambiati. Controlla il preventivo e rigenera il PDF.', { id: loadingToast });
        return;
      }
      if (doc) {
        const qr = resolveQrTarget(companySettings.website);
        setQrNote(options.hideFooter || options.excludeQr ? 'QR escluso dal PDF.' : qr.ok ? `Il QR del PDF apre ${qr.url}` : `QR non inserito: ${qr.message}`);
        pdfImageCount.current = getEmbeddedPdfImageCount(doc);
        lastPdfRun.current = { lang: selectedLang, options: { ...options }, quote: quoteSnapshot, client: clientSnapshot };
        setPdfDoc(doc);
        setPdfDelivery({ quote: quoteSnapshot, client: clientSnapshot });
        setPdfName(`Preventivo_${localQuote.quoteNumber || localQuote.id.slice(0, 6)}.pdf`);
        setIsPdfModalOpen(true);
        const skipped = getSkippedPdfImages(doc);
        const untranslated = getUntranslatedBlocks(doc);
        if (untranslated.length) {
          toast(<div role="alert" className="grid gap-2">
            <span>{untranslated.length === 1 ? '1 blocco non è stato tradotto' : `${untranslated.length} blocchi non sono stati tradotti`} e potrebbe essere rimasto in italiano: «{untranslated.slice(0, 3).map(b => b.text.replace(/<[^>]+>/g, '').slice(0, 40)).join('», «')}».</span>
            <span className="flex gap-2">
              <button type="button" className="quiet" onClick={() => { toast.dismiss(); void handleGeneratePdf(selectedLang, options); }}>Riprova solo i blocchi mancanti</button>
              <button type="button" className="quiet" onClick={() => { toast.dismiss(); void handleGeneratePdf('it', options); }}>Esporta in italiano</button>
            </span>
          </div>, { id: loadingToast, icon: '⚠️', duration: 15000 });
        } else if (skipped.length) {
          const names = skipped.map(item => item.caption || `foto ${item.index + 1}`).join(', ');
          toast(`PDF pronto, ma ${skipped.length === 1 ? '1 foto non è stata inserita' : `${skipped.length} foto non sono state inserite`}: ${names}.`, { id: loadingToast, icon: '⚠️', duration: 9000 });
        } else toast.success("PDF pronto!", { id: loadingToast });
      } else toast.error('PDF non creato. Riprova.', { id: loadingToast });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        toast('Generazione PDF annullata. Il preventivo non è stato modificato.', { id: loadingToast });
        return;
      }
      console.error('PDF generation failed', error);
      const message = error instanceof Error && error.name === 'PdfFontError' ? error.message : !navigator.onLine && !pdfPrepared()
        ? 'L’esportazione PDF non è ancora pronta offline. Riconnettiti e riprova.'
        : !pdfPrepared()
        ? 'Non è stato possibile preparare il PDF. Verifica la connessione e riprova; se hai appena aggiornato Myllo, ricarica dopo avere salvato.'
        : 'PDF non creato. Riprova.';
      toast.error(message, { id: loadingToast, duration: 7000 });
    } finally {
      generatingPdf.current = false;
      pdfAbort.current = null;
      setPdfGenerating(false);
    }
  };

  // Saves only the contact; resolves true on success. Sends nothing.
  const saveClientEmail = async (raw: string): Promise<boolean> => {
    const email = normalizeEmail(raw);
    if (!isValidEmail(email) || !onUpdateClient) return false;
    const saved = await onUpdateClient({ ...selectedClientInfo, email });
    if (saved === false) return false;
    setClientEmail(email);
    setPdfDelivery(current => current ? { ...current, client: { ...current.client, email } } : current);
    return true;
  };
  const submitSummaryEmail = async () => {
    if (!isValidEmail(emailDraft)) { setEmailDraftError('Indirizzo email non valido. Controlla di avere scritto nome@dominio.it.'); return; }
    setEmailBusy(true);
    try {
      if (await saveClientEmail(emailDraft)) { setEmailDraft(''); setEmailDraftError(''); toast.success('Email del cliente salvata.'); requestAnimationFrame(() => document.getElementById('delivery-summary-title')?.focus()); }
      else setEmailDraftError('Non è stato possibile salvare l’email. Riprova.');
    } catch { setEmailDraftError('Non è stato possibile salvare l’email. Riprova.'); }
    finally { setEmailBusy(false); }
  };

  const confirmPricing = async () => {
    if (reviewing.current || validateDiscountText(latestQuote.current, discountTextRef.current)) return;
    reviewing.current = true;
    setReviewSaving(true);
    try {
      const updated = priced(latestQuote.current);
      const saved = await onUpdateQuote?.(updated);
      if (saved === false) {
        toast.error('Non è stato possibile aggiornare gli importi. Riprova.');
        return;
      }
      latestQuote.current = updated;
      setLocalQuote(updated);
      setNeedsPricingReview(false);
    } catch {
      toast.error('Non è stato possibile aggiornare gli importi. Riprova.');
    } finally {
      reviewing.current = false;
      setReviewSaving(false);
    }
  };

  if (needsPricingReview) return <section className="book quote-panel quote-review space-y-4">
    <button className="quiet" onClick={onBack} disabled={reviewSaving}>‹ {backLabel}</button>
    <h1 className="font-serif text-3xl">Controlla gli importi</h1>
    <p>Gli importi salvati richiedono una verifica. Correggi lo sconto se necessario e conferma i nuovi importi prima di modificare o inviare il documento.</p>
    <div className="entry"><div><strong>Totale salvato</strong><small>Importo originario</small></div><b>{money(storedAmount)}</b></div>
    <div className="quote-amount"><span>Subtotale</span><strong>{money(totals(localQuote).subtotal)}</strong></div>
    <QuoteDiscountField discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText} disabled={reviewSaving} />
    <div className="entry"><div><strong>Totale ricalcolato</strong><small>Con le regole corrette</small></div><b>{discountValidationError ? 'Da verificare' : money(totalCost)}</b></div>
    <button className="action" disabled={reviewSaving || Boolean(discountValidationError)} onClick={() => void confirmPricing()}>{reviewSaving ? 'Salvataggio…' : 'Conferma i nuovi importi'}</button>
  </section>;

  const roomFormActive = isRoomFormActive || !!editingRoomId;
  const isReady = writeStatus === 'ready' && !editingModule;
  const canFinalize = isReady && !discountValidationError;
  const checks = deliveryChecks({ quote: localQuote, client: { email: clientEmail }, company: companySettings, discountTextError: discountValidationError });
  const goToField = (issue: DeliveryIssue) => {
    if (issue.target === 'client-email') {
      requestAnimationFrame(() => document.getElementById('summary-client-email')?.focus());
      return;
    }
    if (issue.target === 'company-profile') { onCompleteProfile?.(); return; }
    setReturnToSummary(true);
    leaveModuleEditor(() => {
      setStep(2);
      if (issue.target === 'discount') requestAnimationFrame(() => requestAnimationFrame(() =>
        document.getElementById('quote-discount')?.focus()));
      else if (issue.target === 'room') {
        const room = localQuote.rooms.find(item => item.id === issue.roomId);
        if (room && !roomFormActive) runWhenSaved(() => onEditRoom(room));
      }
    });
  };
  const openPdf = () => {
    if (!checks.canDownload && checks.errors.some(issue => issue.id === 'empty')) {
      toast.error(`${checks.errors[0].message} Completa il riepilogo prima di creare il PDF.`);
      setStep(3);
      return;
    }
    if (!canFinalize || validateDiscountText(latestQuote.current, discountTextRef.current)) return;
    const pricingIssue = quotePricingIssue(latestQuote.current);
    if (pricingIssue) toast.error(`${pricingIssue} Completa l’ambiente prima di creare il PDF.`, { duration: 7000 });
    else setIsLangModalOpen(true);
  };
  const next = () => {
    if (!validateDiscountText(latestQuote.current, discountTextRef.current)) setStep(3);
  };
  const runWhenSaved = (action: () => void) => {
    if (isReady) action();
  };
  // Leaving the description step never unmounts a module editor with unconfirmed text.
  const leaveModuleEditor = (action: () => void) => {
    if (!moduleStatus.editing) return action();
    if (!moduleStatus.dirty) { step1Ref.current?.discard(); return action(); }
    setPendingLeave(() => action);
  };
  const resolveLeave = (choice: 'save' | 'discard' | 'continue') => {
    const action = pendingLeave;
    setPendingLeave(null);
    if (choice === 'continue' || !action) return;
    if (choice === 'discard') { step1Ref.current?.discard(); action(); return; }
    if (!step1Ref.current?.save()) return;
    // Proceed only once the confirmed module is stored; a failed save keeps the user here with Riprova.
    void writer.idle().then(() => { if (!writer.failed) action(); });
  };
  const closeLeaveDialog = () => setPendingLeave(null);
  const removeRoom = (id: string) => runWhenSaved(() => {
    const room = latestQuote.current.rooms.find(item => item.id === id);
    if (!room || !window.confirm(`Eliminare “${room.name}” dal preventivo?`)) return;
    updateQuoteData({ rooms: latestQuote.current.rooms.filter(item => item.id !== id) });
  });

  return (
    <div className="quote-editor quote-stack">
      {!roomFormActive && (
        <>
          <div className="quote-editor-header">
            <button type="button" className="quiet" onClick={() => leaveModuleEditor(() => {
              if (parseDiscountText(discountTextRef.current) !== null || window.confirm('Lo sconto non valido non è stato salvato. Uscire comunque?')) onBack();
            })} disabled={writeStatus !== 'ready'}>‹ {backLabel}</button>
            <div className="min-w-0">
              <h1>Preventivo {quoteLabel(localQuote)}</h1>
              <p className="quote-muted">{selectedClientInfo.name}</p>
            </div>
            <button type="button" className="quiet" disabled={!canFinalize || pdfGenerating} onClick={openPdf}>
              <Download size={17} aria-hidden /> {pdfGenerating ? 'Generazione…' : 'PDF'}
            </button>
          </div>
          <nav className="quote-steps" aria-label="Fasi del preventivo">
            {(['Descrizione', 'Lavori', 'Note'] as const).map((name, index) => {
              const phase = (index + 1) as 1 | 2 | 3;
              return <button type="button" key={name} disabled={phase === 3 && Boolean(discountValidationError)} aria-current={step === phase ? 'step' : undefined} onClick={() => {
                if (phase !== step) leaveModuleEditor(() => phase === 3 ? next() : setStep(phase));
              }}><span>{phase}</span>{name}</button>;
            })}
          </nav>
          {step === 2 && !roomFormActive && <div className="quote-history" role="group" aria-label="Cronologia modifiche">
            <button type="button" className="quiet" disabled={!historyFlags.undo || !isReady} onClick={() => applyHistory('undo')} aria-keyshortcuts="Control+Z Meta+Z"><Undo2 size={16} aria-hidden /> Annulla</button>
            <button type="button" className="quiet" disabled={!historyFlags.redo || !isReady} onClick={() => applyHistory('redo')} aria-keyshortcuts="Control+Shift+Z Control+Y"><Redo2 size={16} aria-hidden /> Ripeti</button>
          </div>}
          {editingModule && <p role="status" className="quote-save-error">Conferma o annulla le modifiche al modulo per proseguire.</p>}
          {writeStatus === 'failed' && <div role="alert" className="quote-save-error">Salvataggio non riuscito. <button type="button" className="quiet" onClick={() => updateQuoteData({})}>Riprova</button></div>}
          {step === 2 && returnToSummary && !roomFormActive && <p role="status" className="quote-muted">
            Stai correggendo un dato del riepilogo. <button type="button" className="quiet" onClick={() => { setReturnToSummary(false); setStep(3); }}>Torna al riepilogo</button>
          </p>}
          {step !== 2 && discountValidationError && <p role="alert" className="quote-discount-error">Correggi lo sconto nella fase Lavori per completare il preventivo.</p>}
        </>
      )}
      {step === 1 ? (
        <div className="quote-stack">
          <QuoteWizardStep1 ref={step1Ref} quote={localQuote} templates={templatesForQuote(companySettings.savedModules, localQuote)} onChange={updateQuoteData} onEditingChange={updateModuleStatus} />
          <div className="quote-end"><button type="button" className="action" disabled={editingModule} onClick={() => setStep(2)}>Prosegui ai lavori <ArrowRight size={17} aria-hidden /></button></div>
        </div>
      ) : step === 2 ? (
        localQuote.type === QuoteType.INTERNI ? (
          roomFormActive ? (
            <RoomForm initialData={editingRoomId ? localQuote.rooms.find(room => room.id === editingRoomId) : undefined} onSave={saveRoom} onCancel={onCancelRoom} quoteId={localQuote.id} />
          ) : (
            <QuotePreview quote={localQuote} onChange={updateQuoteData} onNext={next} roomActionsDisabled={!isReady}
              discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText}
              onAddRoom={() => runWhenSaved(onAddRoom)} onEditRoom={room => runWhenSaved(() => onEditRoom(room))}
              onRemoveRoom={removeRoom} onPhotoCommand={applyPhotos} />
          )
        ) : (
          <div className="quote-columns">
            <div className="quote-stack">
              {localQuote.type === QuoteType.ESTERNI ? (
                <ExternalEditor externalArea={localQuote.externalArea} workItems={localQuote.workItems}
                  setExternalArea={externalArea => updateQuoteData({
                    externalArea,
                    // #43: only per-m² rows still equal to the previous area follow it.
                    workItems: relinkAreaItems(localQuote.workItems ?? [], localQuote.externalArea, externalArea),
                  })}
                  setWorkItems={workItems => updateQuoteData({ workItems })} />
              ) : (
                <GenericEditor workItems={localQuote.workItems} setWorkItems={workItems => updateQuoteData({ workItems })} />
              )}
              <RenderingPhotosSection photos={localQuote.renderingPhotos || []} documentId={localQuote.id} onCommand={applyPhotos} />
            </div>
            <QuoteSummary quote={localQuote} onChange={updateQuoteData} onNext={next}
              discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText} />
          </div>
        )
      ) : (
        <section className="book quote-panel quote-stack">
          <div><h2><label htmlFor="quote-notes">Note finali</label></h2><p className="quote-muted" id="quote-notes-help">Le note compaiono alla fine del PDF.</p></div>
          <textarea id="quote-notes" aria-describedby="quote-notes-help" value={localQuote.notes || ''} onChange={event => updateQuoteData({ notes: event.target.value })} rows={7} />
          <section aria-labelledby="delivery-summary-title" className="quote-stack" data-testid="delivery-summary">
            <h2 id="delivery-summary-title" tabIndex={-1}>Riepilogo prima della consegna</h2>
            {checks.errors.length === 0 && checks.warnings.length === 0 && <p className="quote-muted">Nessun problema: il documento è pronto.</p>}
            {checks.errors.length > 0 && <div role="group" aria-label="Da correggere">
              <h3>Da correggere</h3>
              <ul>{checks.errors.map(issue => <li key={issue.id}>
                <span>{issue.message}</span>{' '}
                <button type="button" className="quiet" onClick={() => goToField(issue)}>Vai al campo</button>
              </li>)}</ul>
            </div>}
            {checks.warnings.length > 0 && <div role="group" aria-label="Avvisi facoltativi">
              <h3>Avvisi facoltativi</h3>
              <p className="quote-muted">Non impediscono di salvare la bozza né di scaricare il PDF.</p>
              <ul>{checks.warnings.map(issue => <li key={issue.id}>
                <span>{issue.message}</span>{' '}
                {issue.target === 'company-profile' && onCompleteProfile && <button type="button" className="quiet" onClick={() => goToField(issue)}>Vai al campo</button>}
                {issue.target === 'client-email' && onUpdateClient && <button type="button" className="quiet" onClick={() => goToField(issue)}>Vai al campo</button>}
              </li>)}</ul>
            </div>}
            {onUpdateClient && !isValidEmail(clientEmail) && <form noValidate onSubmit={event => { event.preventDefault(); void submitSummaryEmail(); }}>
              <label htmlFor="summary-client-email">Email del cliente (facoltativa)</label>{' '}
              <input id="summary-client-email" type="email" inputMode="email" value={emailDraft} disabled={emailBusy}
                aria-invalid={Boolean(emailDraftError)} onChange={event => { setEmailDraft(event.target.value); setEmailDraftError(''); }} />{' '}
              <button type="submit" className="quiet" disabled={emailBusy}>{emailBusy ? 'Salvataggio…' : 'Salva email'}</button>
              {emailDraftError && <p role="alert" className="quote-discount-error">{emailDraftError}</p>}
              <p className="quote-muted">Salva solo il contatto del cliente: non invia nulla.</p>
            </form>}
          </section>
          <div className="quote-pdf-footer">
            <div className="quote-total"><span>Totale preventivo</span><strong>{discountValidationError ? 'Da verificare' : money(totalCost)}</strong></div>
            <button type="button" className="action" disabled={!canFinalize || pdfGenerating} onClick={openPdf}><Download size={18} aria-hidden /> Genera PDF</button>
          </div>
        </section>
      )}
      <ModuleLeaveDialog isOpen={pendingLeave !== null && editingModule} canSave={moduleStatus.canSave}
        onSave={() => resolveLeave('save')} onDiscard={() => resolveLeave('discard')} onContinue={closeLeaveDialog} />
      <LanguageSelectModal quote={localQuote} website={companySettings.website} isOpen={isLangModalOpen && canFinalize} onClose={() => setIsLangModalOpen(false)} onConfirm={handleGeneratePdf} initialShowImages={localQuote.showImages} initialLanguage={resolvePdfLanguage(localQuote.pdfLanguage, selectedClientInfo.pdfLanguage)} />
      <PdfViewerModal qrNote={qrNote} profileMissing={missingCompanyProfile(companySettings)} onCompleteProfile={onCompleteProfile} clientEmail={pdfDelivery?.client.email ?? clientEmail} onSaveEmail={onUpdateClient ? saveClientEmail : undefined}
        onSendEmail={canFinalize ? () => { if (!validateDiscountText(latestQuote.current, discountTextRef.current)) return handleSendEmail(); } : undefined}
        isSending={isSendingEmail} suspended={Boolean(lightCopyOffer)} isOpen={isPdfModalOpen && canFinalize} pdfDoc={pdfDoc} fileName={pdfName} onClose={() => setIsPdfModalOpen(false)} />
      {lightCopyOffer && <LightCopyDialog {...lightCopyOffer} recipient={(pdfDelivery?.client || selectedClientInfo).email} busy={isSendingEmail}
        onConfirm={() => void confirmLightCopy()} onCancel={dismissLightCopy} />}
    </div>
  );
};
export default QuoteEditor;
