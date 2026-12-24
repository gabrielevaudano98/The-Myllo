import { useContext, useEffect, useState, useRef } from 'react';
import { SessionContext } from '../contexts/SessionContext';
import { keepRevisionPdf } from '../services/revisionPdf';
import type { jsPDF } from 'jspdf';
import type { Quote, ClientInfo } from '../../types';
import { getAccessToken } from '../services/auth';
import toast from 'react-hot-toast';
import { cents, discountError, totals } from '../domain/quote';
import { quotePricingIssue } from '../domain/roomLines';
import { EMAIL_BASE64_LIMIT, LIGHT_TIERS, canSend, mb, planEmailAttachment, type LightAttempt } from '../domain/emailAttachment';
import { sendIdempotencyKey } from '../domain/sendIdempotency';
import { interpretSendResponse, unreachableOutcome, type SendOutcome } from '../domain/quoteEmailOutcome';

const RESEND_CONFIRM_MS = 15000;

export type LightTier = (typeof LIGHT_TIERS)[number];
/** Builds a separate, optimized copy of the PDF; the original document is never modified. */
export type LightCopyBuilder = (tier: LightTier) => Promise<{ doc: jsPDF; imageCount: number }>;

export interface LightCopyOffer {
  doc: jsPDF;
  base64: string;
  originalBase64Length: number;
  base64Length: number;
  imageCount: number;
  previewUrl: string;
}

/** Revision recorded with the email (#56) and the customer link it carries (#57). */
export interface EmailRevision { revisionId: string; shareUrl?: string }

export function useQuoteEmail(pdfDocument: jsPDF | null, pdfFileName: string, clientInfo: ClientInfo, quote?: Quote | null,
  light?: { originalImageCount: number; build: LightCopyBuilder },
  revision?: { prepare: () => Promise<EmailRevision>; onAccepted?: (revisionId: string) => void }) {
  const userId = useContext(SessionContext)?.userId ?? null;
  const [offer, setOffer] = useState<LightCopyOffer | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [lastSendOutcome, setLastSendOutcome] = useState<SendOutcome | null>(null);
  const busy = useRef(false);
  const pendingBump = useRef(false);
  // Bumped only by an explicit second press after an accepted send; retries keep the same key.
  const attempt = useRef({ scope: '', n: 0 });
  // The outcome of the last attempt for this exact PDF and recipient. After an
  // accepted or unknown outcome, sending again needs a second explicit press.
  const previous = useRef<{ doc: jsPDF; recipient: string; kind: SendOutcome['kind']; armedAt?: number } | null>(null);
  // One revision (and link) per idempotency key: a retry of the same send carries the same ids.
  const prepared = useRef<{ key: string; value: EmailRevision } | null>(null);
  const offerUrl = useRef<string | null>(null);
  offerUrl.current = offer?.previewUrl ?? null;
  // Leaving the editor with the offer open must not leak the preview blob.
  useEffect(() => () => { if (offerUrl.current) URL.revokeObjectURL(offerUrl.current); }, []);
  const closeOffer = () => setOffer(current => { if (current) URL.revokeObjectURL(current.previewUrl); return null; });
  const handleSendEmail = async (override?: { doc: jsPDF; base64: string }) => {
    if (!pdfDocument || !quote || busy.current) return;
    const invalidDiscount = discountError(quote) ?? quotePricingIssue(quote);
    if (invalidDiscount) {
      toast.error(invalidDiscount);
      return;
    }
    if (!quote.quoteNumber) {
      toast.error('Attendi il numero definitivo del preventivo, poi rigenera il PDF.');
      return;
    }
    // The recipient shown in the preview is the one the professional confirms.
    const recipient = (clientInfo.email || '').trim();
    if (!recipient) {
      toast.error('Aggiungi un indirizzo email alla scheda cliente per inviare il PDF.');
      return;
    }
    if (!navigator.onLine) {
      toast.error('Riconnettiti a Internet per inviare il PDF.');
      return;
    }
    const last = previous.current;
    if (!override && last && last.doc === pdfDocument && last.recipient === recipient && last.kind !== 'not-sent') {
      if (!last.armedAt || Date.now() - last.armedAt > RESEND_CONFIRM_MS) {
        last.armedAt = Date.now();
        if (last.kind === 'accepted') pendingBump.current = true;
        toast(last.kind === 'accepted'
          ? `Questo PDF è già stato accettato per l’invio a ${recipient}. Premi di nuovo «Invia email» per inviarlo un’altra volta.`
          : `L’esito dell’invio precedente a ${recipient} non è noto. Verifica prima; premi di nuovo «Invia email» solo per inviarlo comunque.`,
        { id: 'quote-email-resend' });
        return;
      }
    }
    busy.current = true;
    setIsSendingEmail(true);
    const expected = { recipient, quoteNumber: String(quote.quoteNumber), quoteId: quote.id };
    let outcome: SendOutcome;
    try {
      const accessToken = await getAccessToken();
      if (!accessToken) throw new Error('La sessione è scaduta. Accedi di nuovo.');

      const toBase64 = (doc: jsPDF) => { const url = doc.output('datauristring') as string; return url.slice(url.indexOf(',') + 1); };
      const pdfBase64 = override?.base64 ?? toBase64(pdfDocument);
      if (!override && !canSend(pdfBase64.length)) {
        // Over the limit: estimate the encoded size of lighter copies; the user confirms before anything is sent.
        const attempts: LightAttempt[] = [];
        const copies = new Map<string, { doc: jsPDF; base64: string }>();
        if (light && light.originalImageCount > 0) {
          setPreparing(true);
          try {
            for (const tier of LIGHT_TIERS) {
              const copy = await light.build(tier);
              const base64 = toBase64(copy.doc);
              copies.set(tier.id, { doc: copy.doc, base64 });
              attempts.push({ tier, base64Length: base64.length, imageCount: copy.imageCount });
              if (canSend(base64.length)) break;
            }
          } finally { setPreparing(false); }
        }
        const plan = planEmailAttachment(pdfBase64.length, (light?.originalImageCount ?? 0) > 0, attempts);
        if (plan.kind === 'offer-light') {
          const copy = copies.get(plan.attempt.tier.id)!;
          const previewUrl = URL.createObjectURL(copy.doc.output('blob'));
          setOffer({ doc: copy.doc, base64: copy.base64, originalBase64Length: pdfBase64.length, base64Length: plan.attempt.base64Length, imageCount: plan.attempt.imageCount, previewUrl });
          toast(`Il PDF supera il limite email (${mb(pdfBase64.length)} su ${mb(EMAIL_BASE64_LIMIT)}). Controlla la copia alleggerita prima di inviare.`, { id: 'quote-email' });
          busy.current = false;
          setIsSendingEmail(false);
          return;
        }
        if (plan.kind === 'blocked') throw new Error(plan.message);
      }
      if (!canSend(pdfBase64.length)) throw new Error(`PDF troppo grande per l’email (${mb(pdfBase64.length)}). Nulla è stato inviato.`);
      const scope = `${quote.id}|${recipient.toLowerCase()}|${pdfBase64.length}`;
      // A new document or recipient starts again at attempt 0; the bump applies only to the scope it was armed for.
      if (attempt.current.scope !== scope) attempt.current = { scope, n: 0 };
      else if (pendingBump.current) attempt.current = { scope, n: attempt.current.n + 1 };
      pendingBump.current = false;
      const idempotencyKey = await sendIdempotencyKey(quote.id, pdfBase64, recipient, attempt.current.n);
      if (revision && prepared.current?.key !== idempotencyKey) prepared.current = { key: idempotencyKey, value: await revision.prepare() };
      const sent = revision ? prepared.current?.value : undefined;
      let response: Response | null = null;
      try {
        response = await fetch('/api/send-quote', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            clientId: clientInfo.id,
            quoteId: quote.id,
            pdfBase64,
            fileName: pdfFileName,
            expectedEmail: recipient,
            expectedQuoteNumber: expected.quoteNumber,
            // Total printed on the PDF, same domain function: the server recomputes and compares it.
            expectedTotalCents: cents(totals(quote).totalCost),
            idempotencyKey,
            // The server records this same revision (idempotent): never a second one from the device.
            ...(sent ? { revisionId: sent.revisionId, ...(sent.shareUrl ? { shareUrl: sent.shareUrl } : {}) } : {}),
          }),
        });
      } catch { /* The request may have reached the server: outcome unknown. */ }
      outcome = response
        ? interpretSendResponse(response.ok, response.status, await response.json().catch(() => ({})), expected)
        : unreachableOutcome();
    } catch (error) {
      // Failures before the request is sent: nothing reached the provider.
      outcome = { kind: 'not-sent', retry: 'safe', stale: false, message: error instanceof Error ? error.message : 'Invio email non riuscito.' };
    }
    try {
      previous.current = { doc: pdfDocument, recipient, kind: outcome.kind };
      setLastSendOutcome(outcome);
      if (outcome.kind === 'accepted') {
        toast.success(outcome.message, { id: 'quote-email' });
        const id = prepared.current?.value.revisionId;
        if (id) revision?.onAccepted?.(id);
        // #56: keep the exact PDF that was sent (the light copy when that one went), uploaded in the background.
        if (id && userId) void keepRevisionPdf({ revisionId: id, quoteId: quote.id, pdf: (override?.doc ?? pdfDocument).output('blob'), userId });
      }
      else if (outcome.kind === 'unknown') toast(outcome.message, { id: 'quote-email' });
      else {
        toast.error(outcome.message, { id: 'quote-email' });
        // The server copy differs from this device: replay pending edits and
        // refresh the archive as soon as no form holds the screen.
        if (outcome.stale) window.dispatchEvent(new Event('myllo:archive-stale'));
      }
    } finally {
      busy.current = false;
      setIsSendingEmail(false);
    }
  };

  const confirmLightCopy = async () => {
    if (!offer) return;
    const chosen = offer;
    closeOffer();
    await handleSendEmail({ doc: chosen.doc, base64: chosen.base64 });
  };

  return { handleSendEmail: () => handleSendEmail(), isSendingEmail: isSendingEmail || preparing, lastSendOutcome, lightCopyOffer: offer, confirmLightCopy, dismissLightCopy: closeOffer };
}
