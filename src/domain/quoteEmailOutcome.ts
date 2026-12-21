// Interpretation of /api/send-quote responses (#73). Pure so that it can be
// tested without a browser. "accepted" means the provider accepted the message
// for delivery: it is never presented as delivered to the inbox.

export type SendRetry = 'safe' | 'after-review' | 'verify';
export type SendOutcome =
  | { kind: 'accepted'; message: string; recipient: string; quoteNumber: string; simulated: boolean; documentRef?: string; messageId?: string }
  | { kind: 'not-sent'; message: string; retry: Exclude<SendRetry, 'verify'>; code?: string; stale: boolean }
  | { kind: 'unknown'; message: string; retry: 'verify'; code?: string };

export interface SendExpectation { recipient: string; quoteNumber: string; quoteId: string }

/** Refusals caused by a server copy differing from what the professional confirmed. */
const STALE_CODES = new Set(['RECIPIENT_CHANGED', 'RECIPIENT_MISSING', 'QUOTE_NUMBER_CHANGED', 'QUOTE_TOTAL_MISMATCH']);
const UNKNOWN = 'Invio non confermato: l’esito non è noto. Verifica con il cliente o nella posta inviata prima di riprovare.';

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function interpretSendResponse(httpOk: boolean, httpStatus: number, body: unknown, expected: SendExpectation): SendOutcome {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const code = typeof data.code === 'string' ? data.code : undefined;
  if (httpOk) {
    const recipient = typeof data.recipient === 'string' ? data.recipient : '';
    const quoteNumber = typeof data.quoteNumber === 'string' ? data.quoteNumber : '';
    if (data.sent !== true || data.status !== 'accepted' || !recipient || !quoteNumber ||
        (typeof data.quoteId === 'string' && data.quoteId !== expected.quoteId)) {
      // The server might have accepted the send; never suggest a blind retry.
      return { kind: 'unknown', message: UNKNOWN, retry: 'verify', code };
    }
    const simulated = data.simulated === true;
    const document = data.document && typeof data.document === 'object' ? data.document as Record<string, unknown> : {};
    const documentRef = typeof document.sha256 === 'string' ? document.sha256 : undefined;
    const mismatch = !sameAddress(recipient, expected.recipient) || quoteNumber !== expected.quoteNumber;
    const duplicate = data.duplicate === true;
    const message = (simulated ? 'Simulazione: ' : '') +
      `Preventivo n. ${quoteNumber} accettato dal servizio email per l’invio a ${recipient}. La consegna non è ancora confermata.` +
      (duplicate ? ' Era già stato inviato: non è stato spedito un secondo messaggio.' : '') +
      (mismatch ? ' Attenzione: destinatario o numero diversi da quelli mostrati nell’anteprima.' : '');
    return { kind: 'accepted', message, recipient, quoteNumber, simulated, documentRef,
      messageId: typeof data.messageId === 'string' ? data.messageId : undefined };
  }
  const error = typeof data.error === 'string' && data.error ? data.error : '';
  const retry = data.retry === 'safe' || data.retry === 'after-review' || data.retry === 'verify'
    ? data.retry
    : httpStatus === 504 || httpStatus === 0 ? 'verify' : httpStatus >= 500 ? 'safe' : 'after-review';
  if (retry === 'verify') return { kind: 'unknown', message: error || UNKNOWN, retry, code };
  return { kind: 'not-sent', message: error || 'Invio email non riuscito. Nessun messaggio è stato inviato.', retry, code, stale: Boolean(code && STALE_CODES.has(code)) };
}

/** A request that failed before any HTTP response: the provider may still have received it. */
export const unreachableOutcome = (): SendOutcome => ({ kind: 'unknown', message: UNKNOWN, retry: 'verify' });
