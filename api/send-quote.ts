type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type VercelResponse = {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
};

import { selectTransport, simulateSend, isNonProduction } from './_lib/mailTransport.ts';

const safeFileName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);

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
    res.status(503).json({ error: 'Invio email non ancora configurato.' });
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
    if (!client.email) {
      res.status(400).json({ error: 'Aggiungi un indirizzo email alla scheda cliente.' });
      return;
    }

    // The preview may have been produced before a local contact edit synchronized.
    // Never use an address supplied by the caller as the actual recipient.
    if (expectedEmail !== undefined && (typeof expectedEmail !== 'string' || expectedEmail.trim() !== client.email.trim())) {
      res.status(409).json({ error: 'Il destinatario è cambiato o non è ancora sincronizzato. Controlla la scheda cliente e rigenera il PDF.' });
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

    if (expectedQuoteNumber !== undefined &&
        (typeof expectedQuoteNumber !== 'string' || !expectedQuoteNumber || String(quote.quote_number ?? '') !== expectedQuoteNumber)) {
      res.status(409).json({ error: 'Il numero del preventivo non è ancora aggiornato. Attendi la sincronizzazione e rigenera il PDF.' });
      return;
    }

    const sender = process.env.RESEND_FROM_EMAIL?.replace(/^The Myllo\s*</i, 'Myllo <') || 'Myllo <preventivi@mail.tyave.com>';
    const number = quote.quote_number ? `#${quote.quote_number}` : '';
    const subject = `Il tuo preventivo ${number}`.trim();
    const escapedName = client.name.replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char] as string));

    const attachmentName = safeFileName(fileName.replace(/\.pdf$/i, "")) + ".pdf";
    const transport = selectTransport(process.env, client.email);
    if (transport === 'blocked') {
      console.error('[send-quote] recipient blocked in non-production');
      res.status(403).json({ error: 'Destinatario non autorizzato in questo ambiente di test.', code: 'EMAIL_RECIPIENT_NOT_ALLOWED' });
      return;
    }
    if (transport === 'simulator') {
      const outcome = await simulateSend(process.env, { to: [client.email], subject, attachments: [{ filename: attachmentName, content: pdfBase64 }] });
      if (!outcome.ok) {
        console.error('[send-quote] simulated send failed:', outcome.code);
        res.status(outcome.code === 'EMAIL_TIMEOUT' ? 504 : 502).json({ error: 'Il servizio email non ha accettato il messaggio.', code: outcome.code });
        return;
      }
      res.status(200).json({ sent: true, simulated: true, recipient: client.email, quoteNumber: String(quote.quote_number ?? '') });
      return;
    }
    if (!resendApiKey) {
      res.status(503).json({ error: 'Invio email non ancora configurato.' });
      return;
    }

    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: sender,
        to: [client.email],
        subject,
        text: `Ciao ${client.name}, in allegato trovi il tuo preventivo ${number}.\n\nMyllo`,
        html: `<p>Ciao ${escapedName},</p><p>in allegato trovi il tuo preventivo ${number.replace(/[<>&]/g, "")}.</p><p>Myllo</p>`,
        attachments: [{ filename: attachmentName, content: pdfBase64 }],
      }),
    });
    if (!resendResponse.ok) {
      console.error('[send-quote] Resend request failed:', resendResponse.status);
      res.status(502).json({ error: 'Il servizio email non ha accettato il messaggio.' });
      return;
    }
    res.status(200).json({ sent: true, recipient: client.email, quoteNumber: String(quote.quote_number ?? '') });
  } catch (error) {
    console.error('[send-quote] request failed:', error);
    res.status(500).json({ error: 'Errore durante l’invio del preventivo.' });
  }
}
