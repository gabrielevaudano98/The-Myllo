type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type VercelResponse = {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
};

import { createHash } from 'node:crypto';
import { selectTransport, simulateSend, isNonProduction } from './_lib/mailTransport.ts';

const safeFileName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);

// Outcome contract (#73). `status: 'accepted'` means the provider (or the
// staging simulator) accepted the message for delivery: it never claims that
// the message reached the inbox. Every refusal carries `sent: false` and a
// `retry` hint: 'safe' (nothing was sent), 'after-review' (the data must be
// checked/regenerated first) or 'verify' (the outcome is unknown: a blind
// retry could deliver twice). References are non-sensitive: the quote id and
// number, and a short digest/size of the exact PDF that was submitted.
type Retry = 'safe' | 'after-review' | 'verify';
const refuse = (res: VercelResponse, status: number, code: string, error: string, retry: Retry) =>
  res.status(status).json({ sent: false, code, error, retry });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non supportato.' });
    return;
  }

  const tokenHeader = req.headers.authorization;
  const token = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
  if (!token?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Accedi per inviare un preventivo.' });
    return;
  }

  const dataApiUrl = process.env.VITE_NEON_DATA_API_URL;
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!dataApiUrl) {
    res.status(503).json({ error: 'Neon Data API non configurata.' });
    return;
  }
  if (!resendApiKey && !isNonProduction(process.env)) {
    refuse(res, 503, 'EMAIL_NOT_CONFIGURED', 'Invio email non ancora configurato. Nessun messaggio è stato inviato.', 'safe');
    return;
  }

  const body = req.body as { clientId?: string; quoteId?: string; pdfBase64?: string; fileName?: string; expectedEmail?: string; expectedQuoteNumber?: string | null } | undefined;
  const { clientId, quoteId, pdfBase64, fileName, expectedEmail, expectedQuoteNumber } = body || {};
  if (typeof clientId !== 'string' || typeof quoteId !== 'string' ||
      typeof pdfBase64 !== 'string' || typeof fileName !== 'string' || !fileName.trim()) {
    res.status(400).json({ error: 'Mancano i dati del preventivo.' });
    return;
  }
  if (!/^[\w-]{1,100}$/.test(clientId) || !/^[\w-]{1,100}$/.test(quoteId)) {
    res.status(400).json({ error: 'Identificativo non valido.' });
    return;
  }
  // The caller must state the recipient and number it showed for confirmation:
  // the server never chooses a recipient the professional has not seen.
  if (typeof expectedEmail !== 'string' || !expectedEmail.trim() ||
      typeof expectedQuoteNumber !== 'string' || !expectedQuoteNumber) {
    if (typeof expectedEmail !== 'string' || !expectedEmail.trim()) {
      refuse(res, 400, 'RECIPIENT_NOT_CONFIRMED', 'Conferma il destinatario prima di inviare: aggiungi o verifica l’email nella scheda cliente.', 'after-review');
    } else {
      refuse(res, 409, 'QUOTE_NUMBER_CHANGED', 'Il numero del preventivo non è ancora aggiornato. Attendi la sincronizzazione e rigenera il PDF.', 'after-review');
    }
    return;
  }
  if (!pdfBase64.startsWith('JVBERi0') && !pdfBase64.startsWith('JVBERi1')) {
    res.status(400).json({ error: 'Il documento non ha intestazione PDF.' });
    return;
  }
  if (pdfBase64.length % 4 !== 0 || pdfBase64.length > 3_500_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(pdfBase64)) {
    res.status(413).json({ error: 'Il PDF è troppo grande o non valido.' });
    return;
  }

  const headers = { Authorization: token, Accept: 'application/json' };
  try {
    const clientUrl = new URL(`${dataApiUrl.replace(/\/$/, '')}/clients`);
    clientUrl.searchParams.set('id', `eq.${clientId}`);
    clientUrl.searchParams.set('select', 'id,name,email');
    const clientResponse = await fetch(clientUrl, { headers });
    if (!clientResponse.ok) {
      res.status(401).json({ error: 'Sessione non valida o non autorizzata.' });
      return;
    }
    const clients = await clientResponse.json() as Array<{ id: string; name: string; email: string }>;
    const client = clients[0];
    if (!client) {
      res.status(404).json({ error: 'Cliente non trovato.' });
      return;
    }
    if (!client.email?.trim()) {
      refuse(res, 409, 'RECIPIENT_MISSING', 'Nell’archivio sincronizzato il cliente non ha un indirizzo email. Nessun messaggio è stato inviato: controlla la scheda cliente.', 'after-review');
      return;
    }

    // The preview may have been produced before a local contact edit synchronized,
    // or the contact may have changed on another device. Never use an address
    // supplied by the caller, nor send to one the professional has not confirmed.
    if (expectedEmail.trim().toLowerCase() !== client.email.trim().toLowerCase()) {
      refuse(res, 409, 'RECIPIENT_CHANGED', 'Il destinatario è cambiato su un altro dispositivo o non è ancora sincronizzato. Nessun messaggio è stato inviato: controlla la scheda cliente e conferma di nuovo.', 'after-review');
      return;
    }

    const quoteUrl = new URL(`${dataApiUrl.replace(/\/$/, '')}/quotes`);
    quoteUrl.searchParams.set('id', `eq.${quoteId}`);
    quoteUrl.searchParams.set('client_id', `eq.${clientId}`);
    quoteUrl.searchParams.set('select', 'id,quote_number');
    const quoteResponse = await fetch(quoteUrl, { headers });
    if (!quoteResponse.ok) {
      res.status(401).json({ error: 'Sessione non valida o non autorizzata.' });
      return;
    }
    const quotes = await quoteResponse.json() as Array<{ id: string; quote_number: number }>;
    const quote = quotes[0];
    if (!quote) {
      res.status(404).json({ error: 'Preventivo non trovato per questo cliente.' });
      return;
    }

    if (String(quote.quote_number ?? '') !== expectedQuoteNumber) {
      refuse(res, 409, 'QUOTE_NUMBER_CHANGED', 'Il numero del preventivo non è ancora aggiornato. Attendi la sincronizzazione e rigenera il PDF.', 'after-review');
      return;
    }
    const recipient = client.email.trim();
    const reference = {
      quoteId: quote.id,
      quoteNumber: String(quote.quote_number),
      document: {
        sha256: createHash('sha256').update(pdfBase64).digest('hex').slice(0, 16),
        bytes: Math.floor(pdfBase64.length * 3 / 4) - (pdfBase64.endsWith('==') ? 2 : pdfBase64.endsWith('=') ? 1 : 0),
      },
    };

    const sender = process.env.RESEND_FROM_EMAIL?.replace(/^The Myllo\s*</i, 'Myllo <') || 'Myllo <preventivi@mail.tyave.com>';
    const number = quote.quote_number ? `#${quote.quote_number}` : '';
    const subject = `Il tuo preventivo ${number}`.trim();
    const escapedName = client.name.replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char] as string));

    const attachmentName = safeFileName(fileName.replace(/\.pdf$/i, "")) + ".pdf";
    const transport = selectTransport(process.env, recipient);
    if (transport === 'blocked') {
      console.error('[send-quote] recipient blocked in non-production');
      refuse(res, 403, 'EMAIL_RECIPIENT_NOT_ALLOWED', 'Destinatario non autorizzato in questo ambiente di test. Nessun messaggio è stato inviato.', 'after-review');
      return;
    }
    if (transport === 'simulator') {
      const outcome = await simulateSend(process.env, { to: [recipient], subject, attachments: [{ filename: attachmentName, content: pdfBase64 }] });
      if (!outcome.ok) {
        console.error('[send-quote] simulated send failed:', outcome.code);
        if (outcome.code === 'EMAIL_TIMEOUT') refuse(res, 504, 'EMAIL_TIMEOUT', 'Il servizio email non ha risposto in tempo: l’esito non è noto. Verifica prima di inviare di nuovo.', 'verify');
        else refuse(res, 502, 'EMAIL_REJECTED', 'Il servizio email non ha accettato il messaggio. Nessun messaggio è stato inviato.', 'safe');
        return;
      }
      res.status(200).json({ sent: true, status: 'accepted', simulated: true, recipient, ...reference });
      return;
    }
    if (!resendApiKey) {
      refuse(res, 503, 'EMAIL_NOT_CONFIGURED', 'Invio email non ancora configurato. Nessun messaggio è stato inviato.', 'safe');
      return;
    }

    let resendResponse: Response;
    try {
      resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: sender,
        to: [recipient],
        subject,
        text: `Ciao ${client.name}, in allegato trovi il tuo preventivo ${number}.\n\nMyllo`,
        html: `<p>Ciao ${escapedName},</p><p>in allegato trovi il tuo preventivo ${number.replace(/[<>&]/g, "")}.</p><p>Myllo</p>`,
        attachments: [{ filename: attachmentName, content: pdfBase64 }],
      }),
      });
    } catch (error) {
      // The request may have reached the provider before the connection failed.
      console.error('[send-quote] Resend unreachable:', error instanceof Error ? error.name : 'unknown');
      refuse(res, 504, 'EMAIL_UNCONFIRMED', 'Il servizio email non è raggiungibile e l’esito non è noto. Verifica prima di inviare di nuovo.', 'verify');
      return;
    }
    if (!resendResponse.ok) {
      console.error('[send-quote] Resend request failed:', resendResponse.status);
      if (resendResponse.status >= 500 || resendResponse.status === 429) {
        refuse(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Il servizio email non è disponibile. Nessun messaggio è stato accettato: riprova più tardi.', 'safe');
      } else {
        refuse(res, 502, 'EMAIL_REJECTED', 'Il servizio email non ha accettato il messaggio. Nessun messaggio è stato inviato.', 'safe');
      }
      return;
    }
    const accepted = await resendResponse.json().catch(() => null) as { id?: unknown } | null;
    const messageId = typeof accepted?.id === 'string' && /^[\w-]{1,100}$/.test(accepted.id) ? accepted.id : undefined;
    res.status(200).json({ sent: true, status: 'accepted', recipient, ...reference, ...(messageId ? { messageId } : {}) });
  } catch (error) {
    console.error('[send-quote] request failed:', error);
    refuse(res, 500, 'SEND_FAILED', 'Errore durante la preparazione dell’invio. Nessun messaggio è stato inviato.', 'safe');
  }
}
