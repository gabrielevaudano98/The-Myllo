import { useState, useRef } from 'react';
import type { jsPDF } from 'jspdf';
import type { Quote, ClientInfo } from '../../types';
import { supabase } from '../integrations/neon/client';
import toast from 'react-hot-toast';
import { discountError } from '../domain/quote';
import { quotePricingIssue } from '../domain/roomLines';
import { interpretSendResponse, unreachableOutcome, type SendOutcome } from '../domain/quoteEmailOutcome';

const RESEND_CONFIRM_MS = 15000;

export function useQuoteEmail(pdfDocument: jsPDF | null, pdfFileName: string, clientInfo: ClientInfo, quote?: Quote | null) {
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [lastSendOutcome, setLastSendOutcome] = useState<SendOutcome | null>(null);
  const busy = useRef(false);
  // The outcome of the last attempt for this exact PDF and recipient. After an
  // accepted or unknown outcome, sending again needs a second explicit press.
  const previous = useRef<{ doc: jsPDF; recipient: string; kind: SendOutcome['kind']; armedAt?: number } | null>(null);
  const handleSendEmail = async () => {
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
    if (last && last.doc === pdfDocument && last.recipient === recipient && last.kind !== 'not-sent') {
      if (!last.armedAt || Date.now() - last.armedAt > RESEND_CONFIRM_MS) {
        last.armedAt = Date.now();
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
      const { data } = await supabase.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (!accessToken) throw new Error('La sessione è scaduta. Accedi di nuovo.');

      const dataUrl = pdfDocument.output('datauristring') as string;
      const pdfBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (pdfBase64.length > 3_500_000) throw new Error('PDF troppo grande. Rigeneralo senza immagini.');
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
      if (outcome.kind === 'accepted') toast.success(outcome.message, { id: 'quote-email' });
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

  return { handleSendEmail, isSendingEmail, lastSendOutcome };
}
