import { resolvePdfLanguage } from '../domain/pdfLanguage';
import { useQuoteEmail } from '../hooks/useQuoteEmail';
import { totals, priced, money, requiresPricingReview, quoteLabel, discountError } from '../domain/quote';
import { emptyHistory, recordEdit, undo as undoStep, redo as redoStep, changeKey, canUndo, canRedo, type HistoryState } from '../domain/editHistory';
import { quotePricingIssue } from '../domain/roomLines';
import { createLatestWriter, reconcileIncoming, upsertRoom, type LatestWriter } from '../domain/quoteEditorState';
import { applyPhotoCommand, type PhotoCommand } from '../domain/photoCommands';
import { saveFailed, toSaveOutcome, type SaveOutcome } from '../domain/saveOutcome';
import { deliveryChecks, isValidEmail, normalizeEmail } from '../domain/deliveryChecks';
import React, { useLayoutEffect, useEffect, useState, useCallback, useRef } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType } from '../../types';
import QuoteWizardStep1, { type ModuleEditingStatus, type QuoteWizardStep1Handle } from '../components/QuoteWizardStep1';
import { ModuleLeaveDialog } from '../components/ModuleLeaveDialog';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { NoteField } from '../components/NoteField';
import { countImages, TEXT_IMAGES_MAX } from '../domain/richText';
import { templatesForQuote } from '../domain/modules';
import { QuotePreview } from '../components/QuotePreview';
import { QuoteStepper } from '../components/QuoteStepper';
import { QuoteDiscountInput, QuoteStepBar, QuoteSummaryPanel } from '../components/QuoteSummaryBar';
import { QuoteEditorHeader } from '../components/QuoteEditorHeader';
import { jobPlace, QuoteJobDetails, type ClientContacts } from '../components/QuoteJobDetails';
import { QuoteSendStep, type ReviewPart } from '../components/QuoteSendStep';
import { Button, InlineStatus, TextField, type MenuItem } from '../../components/ui';
import { workPriceId } from '../components/QuoteWorkItems';
import { blockingIssue, DOCUMENT_STEP, hasWork, nextStep, parseStoredStep, resumeStep, SEND_STEP, previousStep, priceWarnings, reviewLines, sendIssues, stepCopy, stepProgress, stepStorageKey, SUBJECT_REQUIRED, type QuoteStep, type SendIssue } from '../domain/quoteSteps';
import { RoomForm, type RoomSaveOptions } from '../components/RoomForm';
import { AlertTriangle, Archive, ArchiveRestore, ArrowRight, BellPlus, BookmarkPlus, CalendarClock, CheckCircle2, ClipboardPen, Copy, Download, Eye, History, Images, Info, Loader2, Redo2, Send, SlidersHorizontal, Undo2, UserRound, WifiOff, XCircle } from 'lucide-react';
import { missingCompanyProfile } from '../domain/companyContact';
import { PdfViewerModal } from '../components/PdfViewerModal';
import { LightCopyDialog } from '../components/LightCopyDialog';
import { resolveQrTarget } from '../domain/qrTarget';
import { LanguageSelectModal, type PdfDialogOptions } from '../components/LanguageSelectModal';
import { canPrewarmPdf, preparePdfExport, loadPdfService, pdfPrepared } from '../services/pdfLoader';
import ExternalEditor from '../components/ExternalEditor';
import GenericEditor from '../components/GenericEditor';
import { relinkAreaItems } from '../domain/workItemUnit';
import { RenderingPhotosSection } from '../components/RenderingPhotosSection';
import { BackLink } from '../components/BackLink';
import { hasUnprintablePhotos, photosKey } from '../services/pdfPhotoCheck';
import '../styles/quote-editor.css';
import toast from 'react-hot-toast';
import { logger } from '../services/logger';
import { acceptQuoteOverwrite, reportQuoteConflict, useQuoteConflict } from '../hooks/useQuoteConflict';
import { useSessionDraft } from '../hooks/useSessionDraft';
import { quoteRevision } from '../domain/quoteRevision';
import { recoveryVerdict, type QuoteRecovery } from '../domain/quoteRecovery';
import type { ModuleDraft } from '../domain/moduleEditor';
import { fileSafeCode } from '../domain/quoteNumbering';
import { LEAVE_DISCARD_EVENT } from '../navigation/useWorkspaceRouter';
import { saveStatusView, type SaveState } from '../services/errors';
import { useSession } from '../contexts/SessionContext';
import { useQuoteCommerce } from '../hooks/useQuoteCommerce';
import { quoteContentKey, quoteSnapshot } from '../domain/revisionSnapshot';
import { useRole } from '../hooks/useRole';
import { QuoteNotes } from '../components/notes/SubjectNotes';
import { useCrm } from '../contexts/CrmContext';
import { FollowUpDialog } from '../components/CommercialDialogs';
import { useQuoteCatalog } from '../hooks/useQuoteCatalog';
import type { RejectReason, StatusAction } from '../domain/quoteLifecycle';
import { QuoteStatusChip } from '../components/QuoteStatusChip';
import { QuoteRevisions, RevisionEditNotice } from '../components/QuoteRevisions';
import { CHANNEL_LABEL, channelIcon, linkNotice, primaryChannel, QuoteShareBar, type QuoteShareBarHandle, type ShareChannel, type ShareNotice, type ShareOutcome } from '../components/QuoteShareBar';
import { ClientKindField } from '../components/ClientKindField';
import { ClientLinkSetup } from '../components/ClientLinkSetup';
import { DeliveryTimeline } from '../components/DeliveryTimeline';
import { PricingBreakdownList, PricingPanel, pricingSummaryLine } from '../components/PricingPanel';
import { initialPricing, pricingErrors, pricingTotals } from '../domain/pricing';
import { pricingInput, quotePricing } from '../domain/quote';
import { copyText, shareMessage, whatsappUrl } from '../services/shareLinks';
import { applyPhotoLink, pdfImageSources, type PhotoLink } from '../services/attachments/migrator';
import { resolvePdfImages } from '../domain/pdfImages';
import { copyName, duplicateRoom } from '../domain/roomMeasurements';
import { useQuoteTemplates } from '../hooks/useQuoteTemplates';
import { importWithRetry } from '../services/chunkRecovery';
import type { Pricing } from '../../types';

// What undo/redo restores: rows, quantities and prices. Sends and other documents are untouched.
type EditSnapshot = Pick<Quote, 'rooms' | 'workItems' | 'externalArea'>;
const snapshotOf = (quote: Quote): EditSnapshot => ({ rooms: quote.rooms, workItems: quote.workItems, externalArea: quote.externalArea });
// Last step per document: UI state on this device only (no document data), failures are harmless.
const readStoredStep = (id: string): QuoteStep => {
  try { return parseStoredStep(globalThis.localStorage?.getItem(stepStorageKey(id))); } catch { return 1; }
};
const writeStoredStep = (id: string, step: QuoteStep) => {
  try {
    globalThis.localStorage?.setItem(stepStorageKey(id), String(step));
    globalThis.localStorage?.removeItem(`myllo:quote-step:${id}`); // left by the four-step editor
  } catch { /* private mode: no resume */ }
};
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
  /** `close: false` (room saved before its copy): keep the room form open for the next write. */
  onSaveRoom: (quote: Quote, options?: RoomSaveOptions) => SaveOutcome | boolean | Promise<SaveOutcome | boolean>;
  onCancelRoom: () => void;
  onBack: () => void;
  /** Name of the back destination (#41): «Preventivi», the client's name, «Home». */
  backLabel?: string;
  onCompleteProfile?: () => void;
  /** «Cambia aspetto» in the preview: Impostazioni, Aspetto del PDF. Absent for those who cannot change it. */
  onChangeAppearance?: () => void;
  /** Opens the client sheet («Altre azioni»). */
  onOpenClient?: () => void;
  /** «Foto prima e dopo» of this quote («Altre azioni»). */
  onOpenPhotos?: () => void;
  /** «Crea una copia» («Altre azioni»): asks who the copy is for. */
  onCopy?: () => void;
  onUpdateQuote?: (updated: Quote) => boolean | Promise<boolean>;
  /** Persists a client edit (only email and phone are changed here). Must not navigate away. */
  onUpdateClient?: (info: ClientInfo) => void | boolean | Promise<void | boolean>;
  isRoomFormActive?: boolean;
  /** Reopen the document on the step where it was left (device-only UI state). Default true. */
  rememberStep?: boolean;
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

type PdfRunOptions = Omit<PdfDialogOptions, 'imageSelection'> & Partial<Pick<PdfDialogOptions, 'imageSelection'>>;

type QuoteEditorContentProps = QuoteEditorProps & { selectedQuote: Quote; selectedClientInfo: ClientInfo };

/**
 * Null guard (#37): nothing to edit without a quote and its client. Kept apart from the editor so
 * every hook below runs unconditionally (Rules of Hooks). No `key`: switching document keeps the
 * same editor instance, which reconciles the new quote itself (step, history, local copy).
 */
const ClientLinkPanel = React.lazy(() => importWithRetry(() => import('../components/ClientLinkPanel')));
const SaveAsTemplate = React.lazy(() => importWithRetry(() => import('../components/SaveAsTemplate')));

export const QuoteEditor: React.FC<QuoteEditorProps> = props => {
  const { selectedQuote, selectedClientInfo } = props;
  if (!selectedQuote || !selectedClientInfo) return null;
  return <QuoteEditorContent {...props} selectedQuote={selectedQuote} selectedClientInfo={selectedClientInfo} />;
};

const QuoteEditorContent: React.FC<QuoteEditorContentProps> = ({
  selectedQuote, selectedClientInfo, companySettings, editingRoomId, onAddRoom, onEditRoom, onSaveRoom, onCancelRoom, onBack, backLabel = 'Preventivi', onCompleteProfile, onChangeAppearance, onOpenClient, onOpenPhotos, onCopy, onUpdateQuote, onUpdateClient, isRoomFormActive = false, rememberStep = true
}) => {
  // Resume where the document was left, but never past a step that now blocks; without work, on Lavori.
  const initialStep = (quote: Quote): QuoteStep => rememberStep
    ? resumeStep(readStoredStep(quote.id), { hasWork: hasWork(quote), discountError: validateDiscountText(quote, formatDiscountText(quote.discount)) })
    : 1;
  const [step, setStepState] = useState<QuoteStep>(() => initialStep(selectedQuote));
  const stepQuoteId = useRef(selectedQuote.id);
  if (stepQuoteId.current !== selectedQuote.id) {
    // Another document in the same editor instance: reopen it on its own step.
    stepQuoteId.current = selectedQuote.id;
    setStepState(initialStep(selectedQuote));
  }
  const setStep = useCallback((next: QuoteStep) => {
    setStepState(next);
    if (rememberStep) writeStoredStep(selectedQuote.id, next);
  }, [rememberStep, selectedQuote.id]);
  // Field (or the step heading) to focus once the requested step is on screen.
  const pendingFocus = useRef<string | null>(null);
  // A room opens from its top; closing it brings the list back where it was.
  const roomFormActive = isRoomFormActive || !!editingRoomId;
  const listScroll = useRef<number | null>(null);
  const keepListScroll = () => { listScroll.current = window.scrollY; };
  useLayoutEffect(() => {
    if (roomFormActive || listScroll.current === null) return;
    window.scrollTo(0, listScroll.current);
    listScroll.current = null;
  }, [roomFormActive]);
  /** Work row shown open when the first step comes back from «Inserisci prezzo». */
  const [openItem, setOpenItem] = useState<string | null>(null);
  // Title, place and contacts on top of the work step; `subjectFlagged` after «Vai al campo» on a missing title.
  const [jobOpen, setJobOpen] = useState(false);
  const [subjectFlagged, setSubjectFlagged] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  const [localQuote, setLocalQuote] = useState<Quote>(selectedQuote);
  const latestQuote = useRef(selectedQuote);
  const [discountText, setDiscountText] = useState(() => formatDiscountText(selectedQuote.discount));
  const discountTextRef = useRef(discountText);
  const [moduleStatus, setModuleStatus] = useState<ModuleEditingStatus>({ editing: false, dirty: false, canSave: false });
  const editingModule = moduleStatus.editing;
  const step1Ref = useRef<QuoteWizardStep1Handle>(null);
  // Navigation requested while a module has unconfirmed changes: wait for Salva / Scarta / Continua.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  // In-app confirmation (shared Dialog) instead of window.confirm: themed, focus-trapped, testable (#51).
  const [ask, setAsk] = useState<{ title: string; message: string; confirmLabel: string; danger: boolean; run: () => void } | null>(null);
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
  // #30: the stored copy changed elsewhere after this editor loaded it.
  const conflict = useQuoteConflict(selectedQuote.id);
  const { userId, workspaceId } = useSession();
  // Single serialised writer: every write carries the editor's latest full quote.
  const persistQuote = useRef(onUpdateQuote);
  persistQuote.current = onUpdateQuote;
  const attempted = useRef<Quote | null>(null);
  const writerRef = useRef<LatestWriter<Quote> | null>(null);
  if (!writerRef.current) writerRef.current = createLatestWriter<Quote>(async quote => { attempted.current = quote; return (await persistQuote.current?.(quote)) === true; }, status => {
    // Stamp the actual local acknowledgement, not a render/effect (which may miss batched transitions).
    if (status === 'ready') {
      setSavedAt(new Date());
      setSavedOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    }
    setWriteStatus(status);
  });
  const writer = writerRef.current;
  const generatingPdf = useRef(false);
  const pdfAbort = useRef<AbortController | null>(null);
  const translationCache = useRef(new Map<string, string>());
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [checkingPhotos, setCheckingPhotos] = useState(false);
  const pdfBusy = pdfGenerating || checkingPhotos;
  // Options chosen in «Opzioni PDF»: reused by every generation while this editor stays open.
  const pdfChoice = useRef<{ lang: string; options: PdfDialogOptions; photos: string } | null>(null);
  // Copy of the quote with the photos kept on the server filled in, for the options dialog only.
  const [photoQuote, setPhotoQuote] = useState<Quote | null>(null);
  // What the PDF was asked for: which button shows the progress, and what leads in the preview.
  const [pdfPurpose, setPdfPurpose] = useState<'preview' | 'download' | ShareChannel>('preview');
  // Cancelling «Opzioni PDF» opened from the preview goes back to the preview.
  const optionsFromPreview = useRef(false);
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
  // Set by «Vai al campo» and «Modifica» in the send step: shows the way back to it.
  const [returnToSend, setReturnToSend] = useState(false);
  // Options of the last generation, so the email can rebuild an optimized copy without touching pdfDoc.
  const lastPdfRun = useRef<{ lang: string; options: Record<string, unknown>; quote: Quote; client: ClientInfo } | null>(null);
  // 0.0.4 slots (status, revisions, share bar, deliveries): null/hidden on servers without the migrations.
  const catalog = useQuoteCatalog(userId);
  const quoteTemplates = useQuoteTemplates(true);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const { isOwner } = useRole();
  const commerce = useQuoteCommerce({ quote: localQuote, client: { ...selectedClientInfo, email: clientEmail }, company: companySettings, userId, workspaceId });
  // «Stati e richiami» off: sends and versions are recorded all the same, without state chip, reminders and prompts.
  const crm = useCrm();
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
    } }, { prepare: commerce.prepareEmail, onAccepted: id => void commerce.markEmailSent(id).then(() => { if (crm && commerce.followUpAvailable) setReminding(true); }) });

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

  const [pdfVersion, setPdfVersion] = useState<number | null>(null);
  // The PDF left the app (saved or shared): step 3 asks whether the client has it.
  const [exported, setExported] = useState(false);
  // #56: the exact file that left, with the content it shows. Kept with the version once the send is confirmed.
  const sentFile = useRef<{ pdf: Blob; key: string } | null>(null);
  const [reminding, setReminding] = useState(false);
  const previewedDoc = useRef<any | null>(null);
  // Customer link of the send in progress: reused until the user confirms it went out.
  const pendingLink = useRef<{ shareId: string; token: string; url: string } | null>(null);
  const shareBar = useRef<QuoteShareBarHandle>(null);
  // Opened by «Vedi le versioni inviate» in the menu; each press mounts the list open again.
  const [revisionsOpened, setRevisionsOpened] = useState(0);
  const [revisionPdf, setRevisionPdf] = useState<{ doc: any; name: string; notice?: string } | null>(null);

  // After a step change: focus the requested field, or the step heading (screen readers hear where they are).
  const focusPending = useCallback(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      if (id === 'quote-work-add') { target.querySelector<HTMLElement>('input, button')?.focus(); return; }
      if (id === 'quote-step-title') document.querySelector('.quote-editor')?.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: id === 'quote-step-title' });
    }));
  }, []);
  useEffect(focusPending, [step, focusPending]);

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

  // #4: the session can end mid-edit and this editor is then unmounted. Edits the archive has not
  // accepted yet, an open module and an incomplete discount are kept for this account only.
  const [recovered, setRecovered] = useState<{ serial: number; module?: ModuleDraft } | null>(null);
  const discardRecovery = useSessionDraft<QuoteRecovery>('quote', selectedQuote.id, () => {
    const kept: QuoteRecovery = {};
    if (writer.unsaved) {
      kept.quote = latestQuote.current;
      kept.bases = [quoteRevision(selectedQuote), attempted.current && quoteRevision(attempted.current)].filter((base): base is string => Boolean(base));
    }
    const module = step1Ref.current?.draft();
    if (module) kept.module = module;
    if (parseDiscountText(discountTextRef.current) === null) kept.discountText = discountTextRef.current;
    return Object.keys(kept).length ? kept : null;
  }, kept => {
    // Amounts under review need their own confirmation first: the copy waits for the next opening.
    if (needsPricingReview) return;
    // New edits already typed here win: the older copy must not come back over them later.
    if (writer.version > 0) { void discardRecovery(); return; }
    const verdict = recoveryVerdict(kept, selectedQuote);
    const quote = verdict === 'apply' || verdict === 'conflict' ? kept.quote : undefined;
    if (!quote && !kept.module && kept.discountText === undefined) { void discardRecovery(); return; }
    if (quote) {
      if (verdict === 'conflict') reportQuoteConflict({ quoteId: quote.id, current: quoteRevision(selectedQuote), deleted: false });
      updateQuoteData(reconcileIncoming(quote, selectedQuote, true));
    }
    const text = kept.discountText ?? (quote ? formatDiscountText(quote.discount) : null);
    if (text !== null) { discountTextRef.current = text; setDiscountText(text); }
    if (kept.module) {
      // A new module puts the focus in its own title.
      if (!kept.module.isNew) { pendingFocus.current = 'quote-step-title'; if (step === DOCUMENT_STEP) focusPending(); }
      setStep(DOCUMENT_STEP);
      setModuleStatus({ editing: true, dirty: true, canSave: Boolean(kept.module.title.trim()) });
    }
    setRecovered(previous => ({ serial: (previous?.serial ?? 0) + 1, module: kept.module }));
    if (verdict !== 'conflict') toast.success('Modifiche recuperate.', { id: 'session-recovery' });
  });
  // The kept copy goes away once everything it held is stored, or the user gives it up.
  const recoverySettled = recovered !== null && writeStatus === 'ready' && !editingModule && parseDiscountText(discountText) !== null;
  useEffect(() => {
    if (!recovered) return;
    if (recoverySettled) { void discardRecovery(); setRecovered(previous => previous && { serial: previous.serial }); }
    const giveUp = () => { void discardRecovery(); };
    window.addEventListener(LEAVE_DISCARD_EVENT, giveUp);
    return () => window.removeEventListener(LEAVE_DISCARD_EVENT, giveUp);
  }, [recovered === null, recoverySettled, discardRecovery]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const saveRoom = useCallback(async (room: CalculatedRoom, options?: RoomSaveOptions): Promise<SaveOutcome> => {
    await writer.idle();
    // Applied to the editor before writing, so any edit made while this write is queued or in
    // flight builds on a quote that already contains the room: a newer write that supersedes
    // this one therefore persists the room too, and can never drop it from disk.
    const next = upsertRoom(latestQuote.current, room);
    latestQuote.current = next;
    setLocalQuote(next);
    let outcome: SaveOutcome | null = null;
    const ok = await writer.write(next, async quote => {
      attempted.current = quote;
      outcome = toSaveOutcome(await onSaveRoom(quote, options), navigator.onLine);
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

  // #61: a photo confirmed by the server while this editor holds the quote is linked here,
  // through the same writer (no save conflict). Not an undoable edit.
  useEffect(() => {
    const onLink = (event: Event) => {
      const link = (event as CustomEvent<PhotoLink>).detail;
      if (!link || link.quoteId !== latestQuote.current.id) return;
      const next = applyPhotoLink(latestQuote.current, link);
      if (next !== latestQuote.current) updateQuoteData({ rooms: next.rooms, renderingPhotos: next.renderingPhotos }, true);
    };
    window.addEventListener('myllo:photo-link', onLink);
    return () => window.removeEventListener('myllo:photo-link', onLink);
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

  useEffect(() => { if (isPdfModalOpen && pdfDoc) previewedDoc.current = pdfDoc; }, [isPdfModalOpen, pdfDoc]);

  /** `preview: false` (WhatsApp share): the document is returned instead of opening the preview. */
  const handleGeneratePdf = async (selectedLang: string, options: PdfRunOptions, run: { preview?: boolean } = {}): Promise<any | null> => {
    if (generatingPdf.current || writeStatus !== 'ready' || editingModule || needsPricingReview ||
        validateDiscountText(latestQuote.current, discountTextRef.current)) return null;
    const pricingIssue = quotePricingIssue(latestQuote.current);
    if (pricingIssue) {
      toast.error(`${pricingIssue} Completa la stanza prima di creare il PDF.`, { duration: 7000 });
      return null;
    }
    let quoteSnapshot = { ...latestQuote.current, totalCost: totals(latestQuote.current).totalCost, pdfLanguage: selectedLang };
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
      // #61: photos kept only on the server or in the device store are filled in for printing only.
      if (userId) quoteSnapshot = (await resolvePdfImages(quoteSnapshot, pdfImageSources(userId))).quote;
      const { generatePDF, getSkippedPdfImages, getUntranslatedBlocks, getEmbeddedPdfImageCount } = await loadPdfService();
      const doc = await generatePDF(quoteSnapshot, clientSnapshot, companySettings, {
        ...options, signal: controller.signal, translationCache: translationCache.current,
        onProgress: ({ completed, total }) => showProgress(`Traduzione ${completed}/${total}…`),
      });
      if (version !== writer.version || validateDiscountText(latestQuote.current, discountTextRef.current)) {
        toast.error('Gli importi sono cambiati. Controlla il preventivo e rigenera il PDF.', { id: loadingToast });
        return null;
      }
      if (doc) {
        const qr = resolveQrTarget(companySettings.website);
        setQrNote(options.hideFooter || options.excludeQr ? 'QR escluso dal PDF.' : qr.ok ? `Il QR del PDF apre ${qr.url}` : qr.reason === 'empty' ? '' : `QR non inserito: ${qr.message}`);
        pdfImageCount.current = getEmbeddedPdfImageCount(doc);
        lastPdfRun.current = { lang: selectedLang, options: { ...options }, quote: quoteSnapshot, client: clientSnapshot };
        setPdfDoc(doc);
        setPdfVersion(version);
        setPdfDelivery({ quote: quoteSnapshot, client: clientSnapshot });
        setPdfName(`Preventivo_${fileSafeCode(localQuote.quoteNumber || localQuote.id.slice(0, 6))}.pdf`);
        if (run.preview !== false) setIsPdfModalOpen(true);
        const skipped = getSkippedPdfImages(doc);
        const untranslated = getUntranslatedBlocks(doc);
        if (untranslated.length) {
          toast(<div role="alert" className="grid gap-2">
            <span>{untranslated.length === 1 ? '1 testo non è stato tradotto' : `${untranslated.length} testi non sono stati tradotti`}: sul PDF resta in italiano: «{untranslated.slice(0, 3).map(b => b.text.replace(/<[^>]+>/g, '').slice(0, 40)).join('», «')}».</span>
            <span className="flex gap-2">
              <button type="button" className="quiet" onClick={() => { toast.dismiss(); void handleGeneratePdf(selectedLang, options); }}>Riprova la traduzione</button>
              <button type="button" className="quiet" onClick={() => { toast.dismiss(); void handleGeneratePdf('it', options); }}>Crea in italiano</button>
            </span>
          </div>, { id: loadingToast, icon: '⚠️', duration: 15000 });
        } else if (skipped.length) {
          const names = skipped.map(item => item.caption || `foto ${item.index + 1}`).join(', ');
          toast(`PDF pronto, ma ${skipped.length === 1 ? '1 foto non è stata inserita' : `${skipped.length} foto non sono state inserite`}: ${names}.`, { id: loadingToast, icon: '⚠️', duration: 9000 });
        } else toast.success("PDF pronto!", { id: loadingToast });
        return doc;
      } else toast.error('PDF non creato. Riprova.', { id: loadingToast });
      return null;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        toast('Generazione PDF annullata. Il preventivo non è stato modificato.', { id: loadingToast });
        return null;
      }
      logger.error('pdf.generation_failed', { error });
      const message = error instanceof Error && error.name === 'PdfFontError' ? error.message : !navigator.onLine && !pdfPrepared()
        ? 'L’esportazione PDF non è ancora pronta offline. Riconnettiti e riprova.'
        : !pdfPrepared()
        ? 'Non è stato possibile preparare il PDF. Verifica la connessione e riprova; se hai appena aggiornato Myllo, ricarica dopo avere salvato.'
        : 'PDF non creato. Riprova.';
      toast.error(message, { id: loadingToast, duration: 7000 });
      return null;
    } finally {
      generatingPdf.current = false;
      pdfAbort.current = null;
      setPdfGenerating(false);
    }
  };

  // Saves only the contact; resolves true on success. Sends nothing.
  const saveContacts = async (contacts: Partial<ClientContacts>): Promise<boolean> => {
    if (!onUpdateClient) return false;
    const saved = await onUpdateClient({ ...selectedClientInfo, email: clientEmail, ...contacts });
    if (saved === false) return false;
    if (contacts.email !== undefined) {
      const { email } = contacts;
      setClientEmail(email);
      setPdfDelivery(current => current ? { ...current, client: { ...current.client, email } } : current);
    }
    return true;
  };
  const saveClientEmail = async (raw: string): Promise<boolean> => {
    const email = normalizeEmail(raw);
    return isValidEmail(email) && saveContacts({ email });
  };
  const submitSummaryEmail = async () => {
    if (!isValidEmail(emailDraft)) { setEmailDraftError('Controlla l’email: serve un indirizzo come nome@dominio.it.'); return; }
    setEmailBusy(true);
    try {
      if (await saveClientEmail(emailDraft)) { setEmailDraft(''); setEmailDraftError(''); toast.success('Email salvata nella scheda del cliente.'); requestAnimationFrame(() => document.getElementById('delivery-summary-title')?.focus()); }
      else setEmailDraftError('Email non salvata. Riprova.');
    } catch { setEmailDraftError('Email non salvata. Riprova.'); }
    finally { setEmailBusy(false); }
  };

  const confirmPricing = async () => {
    if (reviewing.current || validateDiscountText(latestQuote.current, discountTextRef.current)) return;
    reviewing.current = true;
    setReviewSaving(true);
    try {
      const updated = priced(latestQuote.current);
      const saved = await onUpdateQuote?.(updated);
      if (saved !== true) {
        toast.error('Non è stato possibile aggiornare gli importi. Riprova.');
        return;
      }
      latestQuote.current = updated;
      setLocalQuote(updated);
      setSavedAt(new Date());
      setSavedOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
      setNeedsPricingReview(false);
    } catch {
      toast.error('Non è stato possibile aggiornare gli importi. Riprova.');
    } finally {
      reviewing.current = false;
      setReviewSaving(false);
    }
  };

  if (needsPricingReview) return <section className="quote-editor quote-review" aria-labelledby="quote-review-title">
    <div className="quote-editor-header__bar">
      <BackLink label={backLabel} onClick={onBack} disabled={reviewSaving} />
    </div>
    <h1 id="quote-review-title" className="quote-editor-title">Controlla gli importi</h1>
    <p className="quote-review__lead">Il totale salvato non corrisponde al calcolo di oggi. Correggi lo sconto se serve e conferma i nuovi importi: poi puoi modificare e inviare il preventivo.</p>
    <div className="ui-card quote-review__card">
      <dl className="quote-side__rows">
        <div><dt>Totale salvato<small>Importo originario</small></dt><dd>{money(storedAmount)}</dd></div>
        <div><dt>Subtotale</dt><dd>{money(totals(localQuote).subtotal)}</dd></div>
      </dl>
      <QuoteDiscountInput discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText} disabled={reviewSaving} />
      <div className="quote-total"><span>Totale ricalcolato<small>Con le regole corrette</small></span><strong>{discountValidationError ? 'Da verificare' : money(totalCost)}</strong></div>
      <Button size="lg" fullWidth loading={reviewSaving} disabled={Boolean(discountValidationError)} onClick={() => void confirmPricing()}>{reviewSaving ? 'Salvataggio…' : 'Conferma i nuovi importi'}</Button>
    </div>
  </section>;

  const isReady = writeStatus === 'ready' && !editingModule;
  const canFinalize = isReady && !discountValidationError;
  // #59: «Prezzi e IVA». A 0.0.3 document has no `pricing` and keeps its totals; the panel shows
  // what it would be (initialPricing moves the euro discount in) and writes only on a change.
  const pricingValue: Pricing = localQuote.pricing ?? initialPricing(localQuote.discount);
  const pricingView = pricingTotals(quotePricing(localQuote.pricing ? localQuote : { ...localQuote, pricing: pricingValue }), pricingValue);
  const checks = sendIssues(deliveryChecks({ quote: localQuote, client: { email: clientEmail }, company: companySettings, discountTextError: discountValidationError }), localQuote.subject);
  const totalCents = discountValidationError ? null : localQuote.pricing ? pricingView.grossCents : Math.round(totalCost * 100);
  const issues = { ...checks, warnings: [...priceWarnings(localQuote, totalCents), ...checks.warnings] };
  const progress = stepProgress(localQuote);
  const copy = stepCopy(step, localQuote.type);
  const stepInput = { discountError: localQuote.pricing ? null : discountValidationError };
  const pdfCurrent = Boolean(pdfDoc) && pdfVersion === writer.version;

  const runWhenSaved = (action: () => void) => {
    if (isReady) action();
  };
  // Leaving the texts step never unmounts a text editor with unconfirmed text.
  const leaveModuleEditor = (action: () => void) => {
    if (!moduleStatus.editing) return action();
    if (!moduleStatus.dirty) { step1Ref.current?.discard(); return action(); }
    setPendingLeave(() => action);
  };
  const show = (target: QuoteStep, focus: string) => {
    pendingFocus.current = focus;
    if (target === SEND_STEP) setReturnToSend(false);
    if (target !== 1) setOpenItem(null);
    if (target === step) focusPending();
    else setStep(target);
  };
  // Forward moves validate the steps left behind; the first problem gets the focus and a specific message.
  const goTo = (target: QuoteStep) => leaveModuleEditor(() => {
    const issue = target > step ? blockingIssue(step, target, stepInput) : null;
    if (issue) show(issue.step, issue.field);
    else if (target !== step) show(target, 'quote-step-title');
  });
  /** Title, place and contacts open in place on the work step. */
  const openJob = (flagged = false) => leaveModuleEditor(() => {
    setSubjectFlagged(flagged);
    setJobOpen(true);
    show(1, 'quote-subject');
  });
  const showDiscount = () => leaveModuleEditor(() => show(2, latestQuote.current.pricing ? 'quote-pricing' : 'quote-discount'));
  const isRooms = localQuote.type === QuoteType.INTERNI;
  /** First room or work of an empty quote, from the last step. */
  const addWork = () => {
    if (isRooms) runWhenSaved(onAddRoom);
    else leaveModuleEditor(() => show(1, 'quote-work-add'));
  };
  const goToField = (issue: SendIssue) => {
    if (issue.id === 'empty') { addWork(); return; }
    if (issue.target === 'company-profile') { onCompleteProfile?.(); return; }
    if (issue.target === 'client-email') return;
    setReturnToSend(true);
    if (issue.target === 'subject') { openJob(true); return; }
    if (issue.target === 'discount') { showDiscount(); return; }
    if (issue.itemId) {
      const itemId = issue.itemId;
      leaveModuleEditor(() => { setOpenItem(itemId); show(1, workPriceId(itemId)); });
      return;
    }
    leaveModuleEditor(() => {
      show(1, 'quote-step-title');
      if (issue.target === 'room') {
        const room = localQuote.rooms.find(item => item.id === issue.roomId);
        if (room && !roomFormActive) runWhenSaved(() => onEditRoom(room));
      }
    });
  };
  const editPart = (part: ReviewPart) => {
    setReturnToSend(true);
    if (part === 'job') openJob();
    else leaveModuleEditor(() => show(part === 'work' ? 1 : DOCUMENT_STEP, part === 'work' ? 'quote-step-title' : 'quote-texts'));
  };

  /** Everything that must be right before a PDF exists; says what is wrong and leads to it. */
  const pdfAllowed = (): boolean => {
    if (validateDiscountText(latestQuote.current, discountTextRef.current)) { showDiscount(); return false; }
    if (!hasWork(latestQuote.current)) {
      toast.error(localQuote.type === QuoteType.INTERNI ? 'Il preventivo è vuoto: aggiungi almeno una stanza.' : 'Il preventivo è vuoto: aggiungi almeno una lavorazione.');
      return false;
    }
    const pricingIssue = quotePricingIssue(latestQuote.current);
    if (pricingIssue) { toast.error(`${pricingIssue} Completa la stanza prima di creare il PDF.`, { duration: 7000 }); return false; }
    return canFinalize && !pdfBusy;
  };
  const withServerPhotos = async (quote: Quote) => userId ? (await resolvePdfImages(quote, pdfImageSources(userId))).quote : quote;
  const showPdfOptions = (quote: Quote) => { setPhotoQuote(quote); setIsLangModalOpen(true); };
  const openPdfOptions = (fromPreview = false) => {
    if (!pdfAllowed()) return;
    optionsFromPreview.current = fromPreview;
    if (fromPreview) setIsPdfModalOpen(false);
    else setPdfPurpose('preview');
    const quote = latestQuote.current;
    showPdfOptions(quote);
    // Photos kept only on the server are filled in while the dialog is already open.
    if (userId) void withServerPhotos(quote).then(resolved => setPhotoQuote(current => current === quote ? resolved : current));
  };
  const closePdfOptions = () => {
    setIsLangModalOpen(false);
    if (optionsFromPreview.current) { optionsFromPreview.current = false; setIsPdfModalOpen(true); }
  };
  const confirmPdfOptions = (lang: string, options: PdfDialogOptions) => {
    optionsFromPreview.current = false;
    pdfChoice.current = { lang, options, photos: photosKey(latestQuote.current) };
    void handleGeneratePdf(lang, options);
  };
  /**
   * The PDF with the usual settings, without asking (#134): language of the quote or of the client, or
   * what was chosen in «Opzioni PDF». The dialog opens by itself only when some photo cannot be printed,
   * because leaving it out needs the user's confirmation (#81).
   */
  const pdfLanguage = () => pdfChoice.current?.lang ?? resolvePdfLanguage(localQuote.pdfLanguage, selectedClientInfo.pdfLanguage);
  const createPdf = async (purpose: 'preview' | 'download' | ShareChannel): Promise<any | null> => {
    if (!pdfAllowed()) return null;
    setPdfPurpose(purpose);
    const quote = latestQuote.current;
    const chosen = pdfChoice.current;
    const samePhotos = chosen?.photos === photosKey(quote);
    const options: PdfRunOptions = chosen
      ? { ...chosen.options, ...(samePhotos ? {} : { imageSelection: undefined }) }
      : { hideFooter: false, showDetails: true, showImages: quote.showImages !== false, excludeQr: false };
    if (options.showImages && !samePhotos && photosKey(quote)) {
      setCheckingPhotos(true);
      try {
        const resolved = await withServerPhotos(quote);
        if (await hasUnprintablePhotos(resolved)) { optionsFromPreview.current = false; showPdfOptions(resolved); return null; }
      } finally { setCheckingPhotos(false); }
    }
    return handleGeneratePdf(pdfLanguage(), options, { preview: purpose === 'preview' || purpose === 'email' });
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
    if (!room) return;
    setAsk({ title: `Eliminare “${room.name}”?`, message: 'La stanza verrà rimossa dal preventivo.', confirmLabel: 'Elimina stanza', danger: true,
      run: () => {
        const index = latestQuote.current.rooms.findIndex(item => item.id === id);
        updateQuoteData({ rooms: latestQuote.current.rooms.filter(item => item.id !== id) });
        toast.success(`«${room.name}» eliminata`);
        // The menu that asked is gone with its row: on to the next room, or to «Aggiungi stanza».
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const rows = document.querySelectorAll<HTMLElement>('.rooms .room-row__open');
          (rows[Math.min(index, rows.length - 1)] ?? document.querySelector<HTMLElement>('.rooms .myllo-button'))?.focus();
        }));
      } });
  });
  const duplicateRoomInQuote = (id: string) => runWhenSaved(() => {
    const rooms = latestQuote.current.rooms;
    const room = rooms.find(item => item.id === id);
    if (!room) return;
    // Same rule as «Duplica stanza» inside the room: notes and photos stay on the original.
    const name = copyName(room.name, rooms.map(item => item.name));
    updateQuoteData({ rooms: [...rooms, duplicateRoom(room, name, () => crypto.randomUUID())] });
    toast.success(`«${name}» aggiunta: stesse misure e lavorazioni di «${room.name}».`);
  });
  const changeSubject = (subject: string) => {
    if (subject.trim()) setSubjectFlagged(false);
    updateQuoteData({ subject });
  };
  const leaveEditorTo = (leave: () => void) => leaveModuleEditor(() => {
    if (parseDiscountText(discountTextRef.current) !== null) { leave(); return; }
    setAsk({ title: 'Uscire senza salvare lo sconto?', message: 'Lo sconto non valido non è stato salvato.', confirmLabel: 'Esci comunque', danger: false, run: leave });
  });
  const leaveEditor = () => leaveEditorTo(onBack);

  const pricingDefaults: Pricing = companySettings.pricingDefaults ?? { vat: { mode: 'esclusa' } };
  const totalText = discountValidationError ? 'Da verificare' : localQuote.pricing ? money(pricingView.grossCents / 100) : money(totalCost);
  const savedDiscount = totals(localQuote).discount;
  // Euro discount of a 0.0.3 document → panel: a text that is not an amount must not outlive its field.
  const changePricing = (next: Pricing) => {
    if (!latestQuote.current.pricing && parseDiscountText(discountTextRef.current) === null) {
      discountTextRef.current = formatDiscountText(latestQuote.current.discount);
      setDiscountText(discountTextRef.current);
    }
    updateQuoteData({ pricing: next });
  };
  const previous = previousStep(step);
  const following = nextStep(step);
  // Local save state: the workspace header owns remote replay/confirmation.
  // An unconfirmed module or an incomplete discount is a draft even after a previous local save.
  const saveState: SaveState = writeStatus === 'failed' ? { state: 'failed' }
    : writeStatus === 'saving' ? { state: 'saving' }
    : moduleStatus.dirty || parseDiscountText(discountText) === null ? { state: 'dirty' }
    : savedAt ? { state: 'saved', at: savedAt, offline: savedOffline }
    : { state: 'idle' };
  const save = saveStatusView(saveState);
  const SaveIcon = save.tone === 'danger' ? XCircle : save.tone === 'offline' ? WifiOff
    : save.tone === 'warning' ? AlertTriangle : save.tone === 'success' ? CheckCircle2
    : saveState.state === 'saving' ? Loader2 : Info;
  const saveStatus = <InlineStatus quiet live="polite" tone={save.tone}>{save.text}</InlineStatus>;
  const barStatus = <span className="quote-save" data-tone={save.tone} data-idle={saveState.state === 'idle' || undefined} role="status" aria-atomic="true">
    <SaveIcon size={14} aria-hidden className={saveState.state === 'saving' ? 'ui-spinner' : undefined} />
    <span aria-hidden="true">{save.short}{save.time && <span className="quote-save__time"> {save.time}</span>}</span>
    <span className="sr-only">{save.text}</span>
  </span>;

  // The preview is where the PDF is printed or emailed; one that is still current is reused.
  const openPreview = (purpose: 'preview' | 'email' = 'preview') => {
    if (pdfCurrent && canFinalize) { setPdfPurpose(purpose); setIsPdfModalOpen(true); }
    else void createPdf(purpose);
  };
  const contentKey = () => quoteContentKey(quoteSnapshot(latestQuote.current));
  const rememberFile = (pdf: Blob) => { sentFile.current = { pdf, key: contentKey() }; };
  const pdfExported = (doc: any) => {
    setExported(true);
    try { rememberFile(doc.output('blob')); } catch (error) { logger.warn('quote.keep_pdf_failed', { error }); }
  };
  /** The file to keep with this send: never one printed before the last changes. */
  const fileToKeep = (): Blob | undefined => {
    if (sentFile.current?.key === contentKey()) return sentFile.current.pdf;
    if (!pdfCurrent) return undefined;
    try { return pdfDoc.output('blob'); } catch { return undefined; }
  };
  const downloadPdf = async () => {
    const doc = pdfCurrent && canFinalize ? pdfDoc : await createPdf('download');
    if (!doc) return;
    try { doc.save(pdfFileName()); pdfExported(doc); } catch { toast.error('Non riesco a scaricare il PDF. Riprova.'); }
  };
  const pdfFileName = () => `Preventivo_${fileSafeCode(localQuote.quoteNumber || localQuote.id.slice(0, 6))}.pdf`;
  const shareText = (url?: string) => url
    ? shareMessage({ companyName: companySettings.name, subject: localQuote.subject, quoteRef: quoteLabel(localQuote), url })
    : `Buongiorno, le invio il preventivo ${localQuote.subject?.trim() ? `«${localQuote.subject.trim()}»` : quoteLabel(localQuote)}${companySettings.name?.trim() ? ` di ${companySettings.name.trim()}` : ''}. Lo trova in allegato.`;
  // WhatsApp · Copia link · Email (slot quote-share). The state turns «Inviato» only after «Sì, l'ho mandato».
  const shareQuote = async (channel: ShareChannel): Promise<ShareOutcome> => {
    if (!canFinalize) return { kind: 'error', message: 'Attendi il salvataggio, poi riprova.' };
    const confirm = commerce.available;
    if (channel === 'email') { openPreview('email'); return { kind: 'cancelled' }; }
    if (commerce.linkAvailable) {
      const link = pendingLink.current ?? (pendingLink.current = commerce.newLink());
      if (channel === 'copy') return await copyText(link.url) ? { kind: 'shared', needsConfirmation: confirm } : { kind: 'error', message: 'Non riesco a copiare il link: riprova.', retry: true };
      window.open(whatsappUrl(selectedClientInfo.phone, shareText(link.url)), '_blank', 'noopener,noreferrer');
      return { kind: 'shared', needsConfirmation: confirm };
    }
    // #67: a translated PDF is read once before it reaches the client.
    if (pdfLanguage() !== 'it' && !(pdfCurrent && previewedDoc.current === pdfDoc)) {
      toast('Il PDF è tradotto: controllalo, poi chiudi l’anteprima e invia.', { duration: 6000 });
      openPreview();
      return { kind: 'cancelled' };
    }
    // Without the customer area WhatsApp carries the PDF itself.
    const doc = pdfCurrent ? pdfDoc : await createPdf('whatsapp');
    if (!doc) return { kind: 'cancelled' };
    const file = new File([doc.output('blob')], pdfFileName(), { type: 'application/pdf' });
    const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
    if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file], text: shareText() } as ShareData); }
      catch (error) { if (error instanceof Error && error.name === 'AbortError') return { kind: 'cancelled' }; throw error; }
    } else {
      doc.save(file.name);
      window.open(whatsappUrl(selectedClientInfo.phone, shareText()), '_blank', 'noopener,noreferrer');
    }
    rememberFile(file);
    return { kind: 'shared', needsConfirmation: confirm };
  };
  const confirmSent = async (channel: ShareChannel): Promise<ShareNotice | void> => {
    if (!commerce.available || channel === 'email') return;
    const link = commerce.linkAvailable ? pendingLink.current : null;
    pendingLink.current = null;
    try {
      await commerce.finalize(channel === 'copy' ? 'link' : 'whatsapp', link ? { shareId: link.shareId, token: link.token } : undefined, link ? undefined : fileToKeep());
      if (link) return linkNotice(await commerce.linkActivation(link.shareId));
    } catch (error) {
      logger.error('quote.finalize_failed', { error });
      toast.error('Non riesco a registrare l’invio. Riprova da «Invia».');
    }
  };
  // #52: printed, handed over or sent from another app. Same revision and state as a send from here.
  const canMarkSent = Boolean(crm && commerce.view && (commerce.view.status === 'draft' || commerce.view.unsentChanges));
  const markSent = (channel: 'manual' | 'pdf') => leaveModuleEditor(() => {
    if (issues.errors.length) { show(SEND_STEP, 'quote-step-title'); toast('Prima sistema i punti indicati, poi segna il preventivo come inviato.'); return; }
    if (!canFinalize) { toast('Attendi il salvataggio, poi riprova.'); return; }
    setAsk({
      title: 'L’hai già mandato al cliente?', danger: false, confirmLabel: 'Sì, segna come inviato',
      message: 'Il preventivo passa a «Inviato» e Myllo conserva questa versione. Al cliente non parte nulla.',
      run: () => void commerce.finalize(channel, undefined, fileToKeep()).then(() => {
        setExported(false);
        toast.success('Segnato come inviato');
        if (commerce.followUpAvailable) setReminding(true);
      }).catch(error => {
        logger.error('quote.mark_sent_failed', { error });
        toast.error('Non riesco a segnare il preventivo come inviato. Riprova.');
      }),
    });
  });
  const hasPhone = Boolean(selectedClientInfo.phone?.trim());
  const hasEmail = isValidEmail(clientEmail);
  const shareBlocked = issues.errors.length ? { message: 'Per inviare sistema prima i punti qui sopra.' }
    : writeStatus === 'saving' ? { message: 'Attendi il salvataggio delle modifiche.', quiet: true }
    : !isReady ? { message: 'Salva le modifiche prima di inviare.' } : undefined;
  // #56: the file that was sent; rebuilt from the sent data (and labelled) only when it was never kept.
  const showRevisionPdf = async (revisionId: string) => {
    if (!userId) return;
    const { openRevisionPdf, RevisionPdfError } = await import('../services/revisionPdf');
    try {
      const sentVersion = Array.isArray(commerce.revisions) ? commerce.revisions.find(item => item.id === revisionId) : undefined;
      setRevisionPdf(await openRevisionPdf(revisionId, { userId, printedRef: sentVersion?.printedRef, revisionNo: sentVersion?.revisionNo }));
    } catch (error) {
      if (error instanceof RevisionPdfError) {
        if (error.code === 'OFFLINE') toast('Il PDF di questa versione si apre quando torni online.');
        else toast.error('Versione non trovata.');
        return;
      }
      logger.error('quote.revision_pdf_failed', { error });
      toast.error('Non riesco ad aprire il PDF di questa versione. Riprova.');
    }
  };
  const linkSetup = commerce.linkSetup;
  const delivery = <>
    <ClientKindField value={localQuote.clientKind} onChange={clientKind => updateQuoteData({ clientKind })} />
    {/* SLOT-004: quote-share — the channel that fits the client's contacts first. */}
    <QuoteShareBar ref={shareBar} primary={primaryChannel(hasPhone, hasEmail)} primaryInBar
      linkAvailable={commerce.linkAvailable} online={commerce.online} blocked={shareBlocked}
      busy={isSendingEmail ? 'email' : !pdfBusy ? null : pdfPurpose === 'email' ? 'email' : pdfPurpose === 'whatsapp' ? 'whatsapp' : null}
      hasClientPhone={hasPhone} hasClientEmail={hasEmail}
      emailForm={onUpdateClient && <form noValidate className="quote-email-form" onSubmit={event => { event.preventDefault(); void submitSummaryEmail(); }}>
        <TextField id="summary-client-email" type="email" inputMode="email" autoComplete="email" spellCheck={false} label="Email del cliente" autoFocus
          value={emailDraft} disabled={emailBusy} error={emailDraftError || undefined}
          onChange={event => { setEmailDraft(event.target.value); setEmailDraftError(''); }} />
        <Button type="submit" variant="secondary" loading={emailBusy}>{emailBusy ? 'Salvataggio…' : 'Salva email'}</Button>
      </form>}
      onShare={shareQuote} onConfirmSent={confirmSent} onRemindLater={crm && commerce.followUpAvailable ? commerce.remindLater : undefined} />
    <div className="quote-send__pdf" role="group" aria-label="PDF del preventivo">
      <Button className="quote-only-phone" variant="outline" iconStart={<Eye size={18} aria-hidden />} disabled={!isReady || pdfBusy} loading={pdfBusy && pdfPurpose === 'preview'} onClick={() => openPreview()}>Vedi il PDF</Button>
      <Button variant="outline" iconStart={<Download size={18} aria-hidden />} disabled={!isReady || pdfBusy} loading={pdfBusy && pdfPurpose === 'download'} onClick={() => void downloadPdf()}>Scarica PDF</Button>
      <Button variant="ghost" iconStart={<SlidersHorizontal size={18} aria-hidden />} disabled={!isReady || pdfBusy} onClick={() => openPdfOptions()}>Opzioni PDF</Button>
    </div>
    {exported && canMarkSent && <InlineStatus tone="info" action={<Button variant="outline" onClick={() => markSent('pdf')}>Segna come inviato</Button>}>
      Hai mandato il PDF al cliente?
    </InlineStatus>}
    {linkSetup && <ClientLinkSetup missing={linkSetup} company={companySettings} workspaceId={workspaceId} isOwner={isOwner}
      online={commerce.online} onCompleteProfile={onCompleteProfile} onAgreementAccepted={commerce.agreementAccepted} />}
  </>;
  const sent = <>
    {/* SLOT-004: quote-delivery */}
    <DeliveryTimeline events={commerce.deliveries} onFixEmail={onUpdateClient ? () => openJob() : onOpenClient && (() => leaveEditorTo(onOpenClient))} onResend={() => openPreview('email')} />
    {commerce.linkAvailable && <React.Suspense fallback={null}>
      <ClientLinkPanel quoteId={localQuote.id} userId={userId} lastSentRevisionId={commerce.record?.lastSentRevisionId ?? null} />
    </React.Suspense>}
    {/* SLOT-004: quote-revisions — loaded only when opened. */}
    {commerce.revisionCount > 0 && <div id="quote-revisions" tabIndex={-1}>
      <QuoteRevisions key={revisionsOpened} defaultOpen={revisionsOpened > 0}
        revisions={Array.isArray(commerce.revisions) && commerce.revisions.length === 0 ? null : commerce.revisions}
        count={commerce.revisionCount} onOpen={commerce.loadRevisions} onRetry={commerce.loadRevisions}
        showAuthor={false} onOpenPdf={id => void showRevisionPdf(id)} />
    </div>}
  </>;

  // One action per step: go on, then send. In the last step the desktop card already shows the channels, so the column opens the preview.
  const channel = primaryChannel(hasPhone, hasEmail);
  const blocker = issues.errors.find(issue => issue.id === 'empty') ?? issues.errors[0];
  const primary = following
    ? { label: stepCopy(following, localQuote.type).enter, short: 'Prosegui', variant: step === 1 && !hasWork(localQuote) ? 'outline' as const : undefined, onClick: () => goTo(following), icon: <ArrowRight size={18} aria-hidden /> }
    : blocker ? { label: hasWork(localQuote) ? 'Vai al campo da sistemare' : isRooms ? 'Aggiungi stanza' : 'Aggiungi lavorazione', short: hasWork(localQuote) ? 'Vai al campo' : undefined, onClick: () => goToField(blocker), disabled: !hasWork(localQuote) && isRooms && !isReady }
    : { label: CHANNEL_LABEL[channel], onClick: () => shareBar.current?.share(channel), icon: channelIcon(channel),
      loading: isSendingEmail || (pdfBusy && pdfPurpose === channel), disabled: Boolean(shareBlocked) || pdfBusy };
  const desktopPrimary = following || blocker ? undefined
    : { label: 'Vedi il PDF', variant: 'outline' as const, onClick: () => openPreview(), icon: <Eye size={18} aria-hidden />, loading: pdfBusy && pdfPurpose === 'preview', disabled: !isReady || pdfBusy };
  const changeStatus = (action: StatusAction, reason?: RejectReason) =>
    void commerce.transition(action, reason).catch(() => toast.error('Questo cambio di stato non è possibile.'));
  const tracked = crm && userId ? commerce.view : null;
  const archiveQuote = (archived: boolean) => void commerce.transition(archived ? 'archive' : 'unarchive').catch(() => toast.error('Non riesco a cambiare la lista. Riprova.'));
  const actions: MenuItem[] = [
    { id: 'job', label: 'Modifica titolo e luogo', icon: <ClipboardPen size={18} />, onSelect: () => openJob() },
    ...(step !== SEND_STEP ? [{ id: 'pdf', label: 'Vedi il PDF', icon: <Eye size={18} />, disabled: !canFinalize || pdfBusy, onSelect: () => openPreview() }] : []),
    ...(onOpenClient ? [{ id: 'client', label: 'Vai al cliente', icon: <UserRound size={18} />, disabled: writeStatus !== 'ready', onSelect: () => leaveEditorTo(onOpenClient) }] : []),
    ...(onOpenPhotos ? [{ id: 'photos', label: 'Foto prima e dopo', icon: <Images size={18} />, disabled: writeStatus !== 'ready', onSelect: () => leaveEditorTo(onOpenPhotos) }] : []),
    // On the work step undo and redo stand beside the title of the list.
    ...((step === 2 || step === DOCUMENT_STEP) && historyFlags.undo ? [{ id: 'undo', label: 'Annulla ultima modifica', icon: <Undo2 size={18} />, disabled: !isReady, onSelect: () => applyHistory('undo') }] : []),
    ...((step === 2 || step === DOCUMENT_STEP) && historyFlags.redo ? [{ id: 'redo', label: 'Ripeti modifica', icon: <Redo2 size={18} />, disabled: !isReady, onSelect: () => applyHistory('redo') }] : []),
    ...(commerce.revisionCount > 0 ? [{ id: 'revisions', label: 'Vedi le versioni inviate', icon: <History size={18} />, onSelect: () => leaveModuleEditor(() => {
      commerce.loadRevisions(); setRevisionsOpened(count => count + 1); show(SEND_STEP, 'quote-revisions');
    }) }] : []),
    ...(onCopy ? [{ id: 'copy', label: 'Crea una copia', icon: <Copy size={18} />, disabled: writeStatus !== 'ready', onSelect: () => leaveEditorTo(onCopy) }] : []),
    ...(quoteTemplates.available ? [{ id: 'template', label: 'Salva come modello', icon: <BookmarkPlus size={18} />, disabled: !isReady, onSelect: () => setSavingTemplate(true) }] : []),
    // About the send, not the state: the state has its own menu beside this one.
    ...(tracked?.status === 'sent' && commerce.followUpAvailable ? [{ id: 'remind', label: 'Imposta un richiamo', icon: <BellPlus size={18} />, onSelect: () => setReminding(true) }] : []),
    ...(tracked?.expired ? [{ id: 'renew', label: 'Allunga la validità', icon: <CalendarClock size={18} />, onSelect: () => leaveModuleEditor(() => show(2, 'quote-validity')) }] : []),
    ...(tracked && tracked.status !== 'draft' && tracked.unsentChanges ? [{ id: 'resent', label: 'Segna le modifiche come inviate', icon: <Send size={18} />, onSelect: () => markSent('manual') }] : []),
    ...(tracked ? [tracked.archived
      ? { id: 'unarchive', label: 'Mostra di nuovo nell’elenco', icon: <ArchiveRestore size={18} />, separated: true, onSelect: () => archiveQuote(false) }
      : { id: 'archive', label: 'Nascondi dall’elenco', icon: <Archive size={18} />, separated: true, onSelect: () => archiveQuote(true) }] : []),
  ];

  const historyTools = (historyFlags.undo || historyFlags.redo) && <div className="quote-history" role="group" aria-label="Cronologia modifiche">
    <Button variant="ghost" disabled={!historyFlags.undo || !isReady} onClick={() => applyHistory('undo')} aria-keyshortcuts="Control+Z Meta+Z" iconStart={<Undo2 size={18} aria-hidden />}><span className="quote-history__label">Annulla</span></Button>
    <Button variant="ghost" disabled={!historyFlags.redo || !isReady} onClick={() => applyHistory('redo')} aria-keyshortcuts="Control+Shift+Z Control+Y" iconStart={<Redo2 size={18} aria-hidden />}><span className="quote-history__label">Ripeti</span></Button>
  </div>;

  return (
    // Fields keep their own text while typing: a recovered document (#4) mounts them again.
    <div key={recovered?.serial ?? 0} className="quote-editor" data-step={step}>
      {roomFormActive ? (
        localQuote.type === QuoteType.INTERNI && <RoomForm initialData={editingRoomId ? localQuote.rooms.find(room => room.id === editingRoomId) : undefined} onSave={saveRoom} onCancel={onCancelRoom} quoteId={localQuote.id} catalog={catalog} />
      ) : (
        <>
          <QuoteEditorHeader backLabel={backLabel} onBack={leaveEditor} backDisabled={writeStatus !== 'ready'} actions={actions}
            title={localQuote.subject?.trim() ?? ''} clientName={selectedClientInfo.name}
            reference={`Preventivo ${quoteLabel(localQuote)}${localQuote.date ? ` del ${localQuote.date}` : ''}`}
            place={jobPlace(localQuote, selectedClientInfo)} onEditJob={() => openJob()} editingJob={step === 1 && jobOpen}
            notes={<QuoteNotes subject={{ clientId: selectedClientInfo.id, quoteId: localQuote.id }} />}
            // SLOT-004: quote-status
            status={<QuoteStatusChip view={crm ? commerce.view : null} disabled={!userId}
              onMark={changeStatus}
              // A quote that is not ready to be sent has no version to keep: only the state changes.
              onMarkSent={() => { if (issues.errors.length) changeStatus('send'); else markSent('manual'); }} />}>
            <RevisionEditNotice view={crm ? commerce.view : null} acceptedWhileEditing={commerce.view?.status === 'accepted' && commerce.view.unsentChanges} />
          </QuoteEditorHeader>
          <QuoteStepper current={step} type={localQuote.type} progress={progress} onSelect={target => { if (target !== step) goTo(target); }} />
          <div className="quote-alerts">
            {conflict && <InlineStatus tone="danger" title={conflict.deleted ? 'Preventivo eliminato in un’altra scheda.' : 'Preventivo modificato altrove.'}
              action={<div className="quote-conflict-actions">
                {!conflict.deleted && <Button variant="outline" onClick={() => { acceptQuoteOverwrite(localQuote.id); updateQuoteData({}); }}>Sovrascrivi con la mia versione</Button>}
                <Button variant="outline" onClick={() => void discardRecovery().then(() => window.location.reload())}>{conflict.deleted ? 'Ricarica' : 'Usa l’altra versione'}</Button>
              </div>}>
              {conflict.deleted
                ? 'Le modifiche di questa pagina non possono essere salvate. Ricarica per tornare all’archivio aggiornato.'
                : 'Dopo l’apertura, questo preventivo è stato salvato in un’altra scheda o aggiornato dal server. Le tue ultime modifiche restano solo in questa pagina: sovrascrivi l’altra versione, oppure usa l’altra versione e perdi queste modifiche.'}
            </InlineStatus>}
            {writeStatus === 'failed' && !conflict && <InlineStatus tone="danger" title="Salvataggio non riuscito."
              action={<Button variant="outline" onClick={() => updateQuoteData({})}>Riprova</Button>}>
              Le modifiche restano in questa pagina: riprova prima di uscire.
            </InlineStatus>}
            {editingModule && <InlineStatus tone="warning">Conferma o annulla il testo che stai scrivendo per proseguire.</InlineStatus>}
            {step === 1 && discountValidationError && <InlineStatus tone="danger" live="off"
              action={<Button variant="outline" onClick={showDiscount}>{localQuote.pricing ? 'Correggi prezzi' : 'Correggi sconto'}</Button>}>
              {localQuote.pricing ? discountValidationError : 'Lo sconto non è valido: correggilo per completare il preventivo.'}
            </InlineStatus>}
            {step !== SEND_STEP && returnToSend && <div className="quote-return">
              <Button variant="outline" iconEnd={<ArrowRight size={18} aria-hidden />} onClick={() => goTo(SEND_STEP)}>Torna all’invio</Button>
            </div>}
          </div>
          <div className="quote-layout">
            <section className="quote-main" aria-labelledby="quote-step-title">
              {step === 1 && <QuoteJobDetails quote={localQuote} client={{ ...selectedClientInfo, email: clientEmail }}
                open={jobOpen} onOpenChange={setJobOpen} onSubjectChange={changeSubject}
                subjectError={subjectFlagged && !localQuote.subject?.trim() ? SUBJECT_REQUIRED : null}
                onWorkSiteChange={workSite => updateQuoteData({ workSite })}
                // The PDF prints the contacts: the next preview is generated again.
                onSaveContacts={onUpdateClient && (async contacts => { const ok = await saveContacts(contacts); if (ok) setPdfVersion(null); return ok; })} />}
              <h2 id="quote-step-title" className="sr-only" tabIndex={-1}>{copy.title}</h2>
              {step === 1 ? (
                localQuote.type === QuoteType.INTERNI ? (
                  <QuotePreview embedded quote={localQuote} onChange={updateQuoteData} onNext={() => goTo(2)} roomActionsDisabled={!isReady}
                    discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText}
                    onAddRoom={() => runWhenSaved(() => { keepListScroll(); onAddRoom(); })} onEditRoom={room => runWhenSaved(() => { keepListScroll(); onEditRoom(room); })}
                    onRemoveRoom={removeRoom} onDuplicateRoom={duplicateRoomInQuote} onPhotoCommand={applyPhotos} tools={historyTools} />
                ) : (
                  <div className="quote-stack">
                    {localQuote.type === QuoteType.ESTERNI ? (
                      <ExternalEditor externalArea={localQuote.externalArea} workItems={localQuote.workItems}
                        setExternalArea={externalArea => updateQuoteData({
                          externalArea,
                          // #43: only per-m² rows still equal to the previous area follow it.
                          workItems: relinkAreaItems(localQuote.workItems ?? [], localQuote.externalArea, externalArea),
                        })}
                        setWorkItems={workItems => updateQuoteData({ workItems })} catalog={catalog} initialOpenId={openItem} tools={historyTools} />
                    ) : (
                      <GenericEditor workItems={localQuote.workItems} setWorkItems={workItems => updateQuoteData({ workItems })} catalog={catalog} initialOpenId={openItem} tools={historyTools} />
                    )}
                    <RenderingPhotosSection photos={localQuote.renderingPhotos || []} documentId={localQuote.id} onCommand={applyPhotos} />
                  </div>
                )
              ) : step === 2 ? (
                <div className="quote-stack">
                  {/* SLOT-004: quote-pricing — replaces the euro discount of 0.0.3 once the panel is used. */}
                  <div id="quote-pricing" tabIndex={-1} className="quote-pricing-slot">
                    <PricingPanel value={pricingValue} totals={pricingView} defaults={pricingDefaults}
                      errors={localQuote.pricing ? pricingErrors(pricingInput(localQuote)) : {}} showTotals={!discountValidationError}
                      euroDiscount={localQuote.pricing ? undefined : <QuoteDiscountInput discountText={discountText} discountError={discountValidationError} onDiscountChange={updateDiscountText} />}
                      onChange={changePricing} />
                  </div>
                </div>
              ) : step === DOCUMENT_STEP ? (
                <div id="quote-texts" tabIndex={-1} className="quote-pricing-slot">
                  <QuoteWizardStep1 resumeDraft={recovered?.module} ref={step1Ref} quote={localQuote} client={selectedClientInfo} settings={companySettings}
                    templates={templatesForQuote(companySettings.savedModules, localQuote)} onChange={updateQuoteData} onEditingChange={updateModuleStatus}
                    onPart={part => part === 'job' ? openJob() : goTo(part === 'works' ? 1 : 2)}
                    notes={<section className="ui-card quote-final-notes">
                          <NoteField key={localQuote.id} id="quote-notes" label="Note per il cliente" optional minHeight="120px" placeholder="Ad esempio: lavori in circa 6 giorni"
                            hint={`Valgono per tutto il preventivo${localQuote.type === QuoteType.INTERNI ? ', non per una sola stanza' : ''}. Il cliente le legge in fondo al PDF, prima della firma.`}
                            text={localQuote.notes} html={localQuote.notesHtml} maxImages={TEXT_IMAGES_MAX - countImages(...(localQuote.customModules ?? []).map(item => item.content))}
                            onChange={note => updateQuoteData({ notes: note.text, notesHtml: note.html })} />
                          {localQuote.type === QuoteType.INTERNI && <p className="quote-muted">Per una nota su una stanza sola, apri la stanza e scrivi nelle «Note per il cliente» di quella stanza.</p>}
                        </section>} />
                </div>
              ) : (
                <QuoteSendStep quote={localQuote} clientName={selectedClientInfo.name}
                  contacts={[selectedClientInfo.phone?.trim(), normalizeEmail(clientEmail)].filter(Boolean).join(' · ')}
                  place={jobPlace(localQuote, selectedClientInfo)} total={totalText} conditions={discountValidationError ? '' : pricingSummaryLine(pricingValue, pricingView)}
                  lines={reviewLines(localQuote)} issues={{ errors: issues.errors, warnings: linkSetup?.profile.length ? issues.warnings.filter(issue => issue.target !== 'company-profile') : issues.warnings }}
                  onEdit={editPart} onIssue={goToField} warningAction={issue => issue.target === 'company-profile' && onCompleteProfile ? 'Completa profilo' : null}
                  delivery={delivery} sent={sent} />
              )}
            </section>
            <QuoteSummaryPanel subtotal={money(totals(localQuote).subtotal)} discount={!discountValidationError && savedDiscount > 0 ? money(savedDiscount) : null} total={totalText}
              optional={pricingView.optionalCents > 0 ? money(pricingView.optionalCents / 100) : null}
              pricing={localQuote.pricing && !discountValidationError ? <PricingBreakdownList totals={pricingView} /> : undefined}>
              <div className="quote-side__status">{saveStatus}</div>
              <QuoteStepBar total={totalText} primary={primary} desktopPrimary={desktopPrimary} status={barStatus}
                back={previous ? { label: `Torna a ${stepCopy(previous, localQuote.type).label}`, onClick: () => goTo(previous) } : null} />
            </QuoteSummaryPanel>
          </div>
        </>
      )}
      {savingTemplate && <React.Suspense fallback={null}>
        <SaveAsTemplate quote={localQuote} client={selectedClientInfo} onSave={quoteTemplates.save} onClose={() => setSavingTemplate(false)} />
      </React.Suspense>}
      <ModuleLeaveDialog isOpen={pendingLeave !== null && editingModule} canSave={moduleStatus.canSave}
        onSave={() => resolveLeave('save')} onDiscard={() => resolveLeave('discard')} onContinue={closeLeaveDialog} />
      <ConfirmationModal isOpen={ask !== null} title={ask?.title ?? ''} message={ask?.message ?? ''} confirmLabel={ask?.confirmLabel} isDanger={ask?.danger}
        onCancel={() => setAsk(null)} onConfirm={() => { const run = ask?.run; setAsk(null); run?.(); }} />
      <LanguageSelectModal key={localQuote.id} quote={photoQuote ?? localQuote} website={companySettings.website} isOpen={isLangModalOpen && canFinalize} onClose={closePdfOptions} onConfirm={confirmPdfOptions} initialShowImages={localQuote.showImages} initialLanguage={resolvePdfLanguage(localQuote.pdfLanguage, selectedClientInfo.pdfLanguage)} />
      <FollowUpDialog target={reminding ? { quoteId: localQuote.id, clientName: selectedClientInfo.name, title: localQuote.subject?.trim() || 'Lavoro senza titolo' } : null}
        onClose={() => setReminding(false)}
        onPick={(_, on) => void commerce.remindOn(on).then(() => toast.success('Promemoria salvato')).catch(() => toast.error('Promemoria non salvato. Riprova.'))} />
      <PdfViewerModal onExported={() => pdfExported(pdfDoc)} onChangeAppearance={onChangeAppearance && (() => leaveEditorTo(onChangeAppearance))} qrNote={qrNote} profileMissing={missingCompanyProfile(companySettings)} onCompleteProfile={onCompleteProfile} clientEmail={pdfDelivery?.client.email ?? clientEmail} onSaveEmail={onUpdateClient ? saveClientEmail : undefined}
        onSendEmail={canFinalize ? () => { if (!validateDiscountText(latestQuote.current, discountTextRef.current)) return handleSendEmail(); } : undefined}
        isSending={isSendingEmail} suspended={Boolean(lightCopyOffer)} sendFirst={pdfPurpose === 'email'} onChangeOptions={() => openPdfOptions(true)} isOpen={isPdfModalOpen && canFinalize} pdfDoc={pdfDoc} fileName={pdfName} onClose={() => setIsPdfModalOpen(false)} />
      <PdfViewerModal isOpen={revisionPdf !== null} pdfDoc={revisionPdf?.doc ?? null} fileName={revisionPdf?.name ?? ''} documentNotice={revisionPdf?.notice} onClose={() => setRevisionPdf(null)} />
      {lightCopyOffer && <LightCopyDialog {...lightCopyOffer} recipient={(pdfDelivery?.client || selectedClientInfo).email} busy={isSendingEmail}
        onConfirm={() => void confirmLightCopy()} onCancel={dismissLightCopy} />}
    </div>
  );
};
export default QuoteEditor;
