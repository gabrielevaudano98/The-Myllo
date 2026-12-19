import { useState, useRef } from 'react';
import type { jsPDF } from 'jspdf';
import type { Quote, ClientInfo } from '../../types';
import { supabase } from '../integrations/neon/client';
import toast from 'react-hot-toast';
import { discountError } from '../domain/quote';
import { quotePricingIssue } from '../domain/roomLines';

export function useQuoteEmail(pdfDocument: jsPDF | null, pdfFileName: string, clientInfo: ClientInfo, quote?: Quote | null) {
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const busy = useRef(false);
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
    if (!navigator.onLine) {
      toast.error('Riconnettiti a Internet per inviare il PDF.');
      return;
    }
    busy.current = true;
    setIsSendingEmail(true);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (!accessToken) throw new Error('La sessione è scaduta. Accedi di nuovo.');

      const dataUrl = pdfDocument.output('datauristring') as string;
      const pdfBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (pdfBase64.length > 3_500_000) throw new Error('PDF troppo grande. Rigeneralo senza immagini.');
      const response = await fetch('/api/send-quote', {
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
          expectedEmail: clientInfo.email || '',
          expectedQuoteNumber: String(quote.quoteNumber),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Invio email non riuscito.');
      if (result.sent !== true || typeof result.recipient !== 'string') {
        // The server might have accepted the send; avoid suggesting a blind retry.
        toast('Invio non confermato. Verifica prima di riprovare.');
        return;
      }
      toast.success(`Preventivo accettato per l’invio a ${result.recipient}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invio email non riuscito.');
    } finally {
      busy.current = false;
      setIsSendingEmail(false);
    }
  };

  return { handleSendEmail, isSendingEmail };
}
