type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type VercelResponse = {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
  setHeader?: (name: string, value: string) => void;
};

import { createHash } from 'node:crypto';
import { errorReason } from './_lib/errorReason.ts';
import { bearerToken, isExpiredToken, rateLimitKey } from './_lib/session.ts';
import { createRateLimiter, fetchWithTimeout, DATA_API_TIMEOUT_MS, PROVIDER_TIMEOUT_MS } from './_lib/limits.ts';
import { isValidIdempotencyKey, isDeliverableAddress, providerKey, claim, complete, release } from './_lib/idempotency.ts';
import { selectTransport, simulateSend, isNonProduction } from './_lib/mailTransport.ts';
import { recomputeStoredQuote, verifyClientTotal } from './_lib/quoteTotals.ts';
import { renderQuoteEmail, senderHeader, replyToAddress, inlineLogo, type EmailBrand } from './_lib/emailTemplates.ts';
import { getShareUrlForRevision } from './_lib/shareLink.ts';
import { companySnapshot, clientSnapshot, stripBytes, printedRef, isUuid, RENDERER_ID } from '../src/domain/revisionSnapshot.ts';
import { validUntilFrom } from '../src/domain/quoteLifecycle.ts';
import type { ClientInfo, CompanySettings, Quote } from '../types.ts';
import type { QuoteTotalsCents } from './_lib/quoteTotals.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';

// Best-effort per-user cap on sends (#31): each call can cost a provider email with a PDF attachment.
export const RATE_LIMIT_MAX = 20;
export const RATE_LIMIT_WINDOW_MS = 60_000;
const limiter = createRateLimiter(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
export const resetRateLimit = limiter.reset;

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

// Persistent send record (#34). Stores no recipient or name: the address is
// shown from the client record. Failure to record never turns a sent email into an error.
async function recordDelivery(
  dataApiUrl: string, token: string,
  row: { user_id?: string; workspace_id?: string; quote_id: string; client_id: string; provider: string; provider_message_id: string | null; idempotency_key: string; document_sha256: string; document_bytes: number; revision_id?: string },
  log: ReturnType<typeof createLogger>,
): Promise<'saved' | 'failed'> {
  try {
    if (!row.user_id) throw new Error('missing_user');
    const insert = (body: object) => fetchWithTimeout(`${dataApiUrl.replace(/\/$/, '')}/quote_deliveries`, {
      method: 'POST',
      headers: { Authorization: token, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ ...body, status: 'accepted' }),
    }, DATA_API_TIMEOUT_MS);
    let response = await insert(row);
    if (!response.ok && row.revision_id) {
      // `revision_id` exists only after migration 0009: record the send without it.
      const { revision_id: _missing, ...base } = row;
      response = await insert(base);
    }
    if (!response.ok) throw new Error(`status_${response.status}`);
    return 'saved';
  } catch (error) {
    log.error('delivery_record_failed', { error: errorReason(error) });
    return 'failed';
  }
}

const rpc = (dataApiUrl: string, token: string, name: string, args: object) =>
  fetchWithTimeout(`${dataApiUrl.replace(/\/$/, '')}/rpc/${name}`, {
    method: 'POST',
    headers: { Authorization: token, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  }, DATA_API_TIMEOUT_MS);

/** Persistent per-company limit (0009). 0 = proceed; unavailable falls back to the in-memory limiter. */
async function takeSendSlot(dataApiUrl: string, token: string, quoteId: string, log: ReturnType<typeof createLogger>): Promise<number> {
  try {
    const response = await rpc(dataApiUrl, token, 'myllo_take_send_slot', { p_quote_id: quoteId });
    if (!response.ok) {
      if (response.status !== 404) log.warn('send_limit_unavailable', { status: response.status });
      return 0;
    }
    const wait = await response.json() as unknown;
    return typeof wait === 'number' && wait > 0 ? wait : 0;
  } catch {
    log.warn('send_limit_unavailable');
    return 0;
  }
}

/** The artisan's company data. A failure only means an unbranded email, never a blocked send. */
async function loadCompany(dataApiUrl: string, token: string, column: 'workspace_id' | 'user_id', value: string | undefined): Promise<CompanySettings | null> {
  if (!value) return null;
  try {
    const url = new URL(`${dataApiUrl.replace(/\/$/, '')}/company_settings`);
    url.searchParams.set(column, `eq.${value}`);
    url.searchParams.set('select', 'settings');
    const response = await fetchWithTimeout(url, { headers: { Authorization: token, Accept: 'application/json' } }, DATA_API_TIMEOUT_MS);
    if (!response.ok) return null;
    const rows = await response.json() as Array<{ settings?: CompanySettings }>;
    return rows[0]?.settings ?? null;
  } catch {
    return null;
  }
}

/** Stable per attempt, so a retry replays the same revision instead of creating another one. */
const derivedRevisionId = (seed: string) => {
  const h = createHash('sha256').update(`myllo-revision|${seed}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

type ClientRow = { id: string; name: string; email: string; address?: string; city?: string; zip?: string; province?: string; tax_id?: string; phone?: string; created_at?: string; pdf_language?: string };
type QuoteRow = { id: string; user_id?: string; workspace_id?: string | null; quote_number: string | number; quote_data?: unknown };

type Recorded = { kind: 'recorded'; id: string; revisionNo: number } | { kind: 'unavailable' } | { kind: 'failed' };

/** Records what is about to leave (#56) with myllo_record_revision, from the server copy just verified. */
async function recordRevision(
  dataApiUrl: string, token: string,
  input: { id: string; quote: QuoteRow; client: ClientRow; company: CompanySettings | null; totals: QuoteTotalsCents; pdfSha256: string },
  log: ReturnType<typeof createLogger>,
): Promise<Recorded> {
  const { quote, client, totals } = input;
  const data = quote.quote_data as Quote;
  const sentAt = new Date().toISOString();
  const taxed = totals.vatMode === 'rate';
  const info: ClientInfo = {
    id: client.id, name: client.name, email: client.email, address: client.address ?? '', city: client.city ?? '', zip: client.zip ?? '',
    province: client.province ?? '', taxId: client.tax_id ?? '', phone: client.phone ?? '', createdAt: client.created_at ?? '', pdfLanguage: client.pdf_language,
  };
  try {
    const response = await rpc(dataApiUrl, token, 'myllo_record_revision', {
      p_revision_id: input.id,
      p_quote_id: quote.id,
      p_channel: 'email',
      p_printed_ref: printedRef({ id: quote.id, quoteNumber: String(quote.quote_number) }).printedRef,
      p_quote_snapshot: stripBytes(data),
      p_totals: { subtotal: totals.subtotalCents, discount: totals.discountCents, net: totals.netCents, vat: taxed ? totals.vatCents : null, gross: taxed ? totals.totalCents : null },
      p_renderer: RENDERER_ID,
      p_client_snapshot: clientSnapshot(info),
      p_company_snapshot: companySnapshot(input.company),
      p_sent_at: sentAt,
      p_valid_until: validUntilFrom(sentAt, data.pricing?.validityDays),
      p_pdf_object_key: null,
      p_pdf_sha256: input.pdfSha256,
    });
    if (response.ok) {
      const row = await response.json() as { id?: unknown; revision_no?: unknown };
      return { kind: 'recorded', id: String(row.id ?? input.id), revisionNo: Number(row.revision_no) };
    }
    const code = (await response.json().catch(() => null) as { code?: unknown } | null)?.code;
    // Migration 0005 absent, or a document over the snapshot size cap (23514): send without a revision.
    if (response.status === 404 && code !== 'P0002' || code === 'PGRST202' || code === '42883' || code === '23514') {
      if (code === '23514') log.warn('revision_too_large');
      return { kind: 'unavailable' };
    }
    log.error('revision_record_failed', { status: response.status, reason: typeof code === 'string' ? code : 'unknown' });
  } catch (error) {
    log.error('revision_record_failed', { error: error instanceof Error ? error.name : 'unknown' });
  }
  return { kind: 'failed' };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const log = createLogger({ context: { route: 'send-quote', requestId: newRequestId() } });
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metodo non supportato.' });
    return;
  }

  const token = bearerToken(req.headers);
  if (!token) {
    res.status(401).json({ error: 'Accedi per inviare un preventivo.' });
    return;
  }

  if (isExpiredToken(token)) {
    res.status(401).json({ error: 'Sessione non valida o scaduta.' });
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

  const body = req.body as { clientId?: string; quoteId?: string; pdfBase64?: string; fileName?: string; expectedEmail?: string; expectedQuoteNumber?: string | null; expectedTotalCents?: unknown; idempotencyKey?: string; revisionId?: unknown; shareUrl?: unknown } | undefined;
  const { clientId, quoteId, pdfBase64, fileName, expectedEmail, expectedQuoteNumber, expectedTotalCents, idempotencyKey } = body || {};
  if (typeof clientId !== 'string' || typeof quoteId !== 'string' ||
      typeof pdfBase64 !== 'string' || typeof fileName !== 'string' || !fileName.trim()) {
    res.status(400).json({ error: 'Mancano i dati del preventivo.' });
    return;
  }
  if (fileName.length > 200) {
    res.status(400).json({ error: 'Nome file non valido.' });
    return;
  }
  if (!isValidIdempotencyKey(idempotencyKey)) {
    refuse(res, 400, 'IDEMPOTENCY_KEY_INVALID', 'Richiesta di invio non valida: ricarica la pagina e riprova. Nessun messaggio è stato inviato.', 'safe');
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
  if (!isDeliverableAddress(expectedEmail.trim())) {
    refuse(res, 400, 'RECIPIENT_INVALID', 'L’indirizzo email del cliente non è valido. Correggilo nella scheda cliente: nessun messaggio è stato inviato.', 'after-review');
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
  let claimedKey: string | null = null;
  try {
    const clientUrl = new URL(`${dataApiUrl.replace(/\/$/, '')}/clients`);
    clientUrl.searchParams.set('id', `eq.${clientId}`);
    // Every column: the client snapshot of the revision records the address as sent.
    clientUrl.searchParams.set('select', '*');
    const clientResponse = await fetchWithTimeout(clientUrl, { headers }, DATA_API_TIMEOUT_MS);
    const retryAfter = clientResponse.ok ? limiter.take(rateLimitKey(token)) : 0;
    if (retryAfter) {
      res.setHeader?.('Retry-After', String(retryAfter));
      refuse(res, 429, 'RATE_LIMITED', 'Troppi invii in poco tempo. Nessun messaggio è stato inviato: riprova tra poco.', 'safe');
      return;
    }
    if (!clientResponse.ok) {
      res.status(401).json({ error: 'Sessione non valida o non autorizzata.' });
      return;
    }
    const clients = await clientResponse.json() as ClientRow[];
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
    // Every column: `workspace_id` exists only after migration 0004 (#55).
    quoteUrl.searchParams.set('select', '*');
    const quoteResponse = await fetchWithTimeout(quoteUrl, { headers }, DATA_API_TIMEOUT_MS);
    if (!quoteResponse.ok) {
      res.status(401).json({ error: 'Sessione non valida o non autorizzata.' });
      return;
    }
    const quotes = await quoteResponse.json() as QuoteRow[];
    const quote = quotes[0];
    if (!quote) {
      res.status(404).json({ error: 'Preventivo non trovato per questo cliente.' });
      return;
    }

    if (String(quote.quote_number ?? '') !== expectedQuoteNumber) {
      refuse(res, 409, 'QUOTE_NUMBER_CHANGED', 'Il numero del preventivo non è ancora aggiornato. Attendi la sincronizzazione e rigenera il PDF.', 'after-review');
      return;
    }
    // Authoritative totals (#28): the synchronized quote is priced again with the shared domain
    // and must match the total printed on the PDF. A client built before this check does not send
    // expectedTotalCents: its stored quote is still validated, without the comparison.
    const totalsCheck = expectedTotalCents === undefined
      ? recomputeStoredQuote(quote.quote_data)
      : verifyClientTotal(quote.quote_data, expectedTotalCents);
    if (!totalsCheck.ok) {
      log.warn('quote_totals_refused', { code: totalsCheck.code, reason: totalsCheck.reason });
      refuse(res, totalsCheck.status, totalsCheck.code, totalsCheck.error, totalsCheck.retry);
      return;
    }
    if (expectedTotalCents === undefined) log.warn('expected_total_missing');
    const recipient = client.email.trim();
    if (!isDeliverableAddress(recipient)) {
      refuse(res, 409, 'RECIPIENT_INVALID', 'L’indirizzo email del cliente non è valido. Correggilo nella scheda cliente: nessun messaggio è stato inviato.', 'after-review');
      return;
    }
    const reference = {
      quoteId: quote.id,
      quoteNumber: String(quote.quote_number),
      document: {
        sha256: createHash('sha256').update(pdfBase64).digest('hex').slice(0, 16),
        bytes: Math.floor(pdfBase64.length * 3 / 4) - (pdfBase64.endsWith('==') ? 2 : pdfBase64.endsWith('=') ? 1 : 0),
      },
    };

    // Duplicate requests (double tap, network retry) never reach the provider twice.
    const dedupeKey = providerKey(idempotencyKey, quote.id, recipient);
    const fingerprint = `${reference.document.sha256}|${reference.document.bytes}`;
    const gate = claim(dedupeKey, fingerprint);
    if (gate.kind === 'duplicate') {
      res.status(200).json({ ...gate.response, duplicate: true });
      return;
    }
    if (gate.kind === 'in-progress') {
      refuse(res, 409, 'SEND_IN_PROGRESS', 'Questo invio è già in corso. Attendi qualche istante: non serve premere di nuovo.', 'verify');
      return;
    }
    if (gate.kind === 'conflict') {
      refuse(res, 409, 'IDEMPOTENCY_KEY_REUSED', 'Il documento è cambiato rispetto a un invio precedente: rigenera il PDF e riprova. Nessun messaggio è stato inviato.', 'after-review');
      return;
    }
    claimedKey = dedupeKey;
    // The record belongs to whoever sends (not to the quote's author) and to the
    // quote's workspace. The Data API has already verified this token.
    const senderId = rateLimitKey(token);
    const owner = {
      user_id: senderId !== 'session' ? senderId : quote.workspace_id ? undefined : quote.user_id,
      ...(quote.workspace_id ? { workspace_id: quote.workspace_id } : {}),
    };
    const attachmentName = safeFileName(fileName.replace(/\.pdf$/i, "")) + ".pdf";
    const transport = selectTransport(process.env, recipient);
    if (transport === 'blocked') {
      log.error('recipient_blocked_non_production');
      refuse(res, 403, 'EMAIL_RECIPIENT_NOT_ALLOWED', 'Destinatario non autorizzato in questo ambiente di test. Nessun messaggio è stato inviato.', 'after-review');
      return;
    }
    if (transport !== 'simulator' && !resendApiKey) {
      refuse(res, 503, 'EMAIL_NOT_CONFIGURED', 'Invio email non ancora configurato. Nessun messaggio è stato inviato.', 'safe');
      return;
    }
    const wait = await takeSendSlot(dataApiUrl, token, quote.id, log);
    if (wait) {
      res.setHeader?.('Retry-After', String(wait));
      refuse(res, 429, 'RATE_LIMITED', 'Troppi invii per la tua impresa. Nessun messaggio è stato inviato: riprova più tardi.', 'safe');
      return;
    }
    const company = await loadCompany(dataApiUrl, token,
      quote.workspace_id ? 'workspace_id' : 'user_id', quote.workspace_id ?? owner.user_id);

    // The revision exists before the email leaves: the client link belongs to a revision.
    const recorded = await recordRevision(dataApiUrl, token, {
      id: isUuid(body?.revisionId) ? body.revisionId.toLowerCase() : derivedRevisionId(dedupeKey),
      quote, client, company, totals: totalsCheck.totals,
      pdfSha256: createHash('sha256').update(Buffer.from(pdfBase64, 'base64')).digest('hex'),
    }, log);
    if (recorded.kind === 'failed') {
      refuse(res, 503, 'REVISION_NOT_RECORDED', 'Non riesco a registrare il preventivo inviato. Nessun messaggio è stato inviato: riprova tra poco.', 'safe');
      return;
    }
    const revision = recorded.kind === 'recorded' ? { revisionId: recorded.id, revisionNo: recorded.revisionNo } : {};
    const shareUrl = recorded.kind === 'recorded'
      ? await getShareUrlForRevision({ revisionId: recorded.id, quoteId: quote.id, token, dataApiUrl, clientShareUrl: body?.shareUrl, env: process.env })
      : null;

    const brand: EmailBrand = { name: company?.name, email: company?.email, phone: company?.phone };
    const logo = inlineLogo(company?.logo);
    const email = renderQuoteEmail({ brand, clientName: client.name, quoteNumber: String(quote.quote_number ?? ''), shareUrl, logoContentId: logo?.content_id });
    const sender = senderHeader(brand.name, process.env.RESEND_FROM_EMAIL);
    // Impostazioni › Invio email (0.0.4): a dedicated address wins over the company email.
    const replyTo = replyToAddress((company as { replyTo?: unknown } | null)?.replyTo) ?? replyToAddress(brand.email);
    const subject = email.subject;
    const delivery = {
      ...owner, quote_id: quote.id, client_id: clientId, idempotency_key: idempotencyKey,
      document_sha256: reference.document.sha256, document_bytes: reference.document.bytes,
      ...(recorded.kind === 'recorded' ? { revision_id: recorded.id } : {}),
    };

    if (transport === 'simulator') {
      const outcome = await simulateSend(process.env, { to: [recipient], subject, attachments: [{ filename: attachmentName, content: pdfBase64 }] });
      if (!outcome.ok) {
        log.error('simulated_send_failed', { code: outcome.code });
        if (outcome.code === 'EMAIL_TIMEOUT') refuse(res, 504, 'EMAIL_TIMEOUT', 'Il servizio email non ha risposto in tempo: l’esito non è noto. Verifica prima di inviare di nuovo.', 'verify');
        else refuse(res, 502, 'EMAIL_REJECTED', 'Il servizio email non ha accettato il messaggio. Nessun messaggio è stato inviato.', 'safe');
        return;
      }
      const record = await recordDelivery(dataApiUrl, token, { ...delivery, provider: 'simulator', provider_message_id: null }, log);
      const result = { sent: true, status: 'accepted', deliveryStatus: 'accepted', record, simulated: true, recipient, ...reference, ...revision };
      complete(dedupeKey, result);
      res.status(200).json(result);
      return;
    }
    let resendResponse: Response;
    try {
      resendResponse = await fetchWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': dedupeKey },
      body: JSON.stringify({
        from: sender,
        to: [recipient],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        text: email.text,
        html: email.html,
        attachments: [{ filename: attachmentName, content: pdfBase64 }, ...(logo ? [logo] : [])],
      }),
      }, PROVIDER_TIMEOUT_MS);
    } catch (error) {
      // The request may have reached the provider before the connection failed.
      log.error('provider_unreachable', { error: error instanceof Error ? error.name : 'unknown' });
      refuse(res, 504, 'EMAIL_UNCONFIRMED', 'Il servizio email non è raggiungibile e l’esito non è noto. Verifica prima di inviare di nuovo.', 'verify');
      return;
    }
    if (!resendResponse.ok) {
      log.error('provider_rejected', { status: resendResponse.status });
      if (resendResponse.status === 409) {
        // Provider-side idempotency: in progress elsewhere, or the key was used with another payload.
        const detail = await resendResponse.json().catch(() => null) as { name?: unknown } | null;
        if (detail?.name === 'concurrent_idempotent_requests') refuse(res, 409, 'SEND_IN_PROGRESS', 'Questo invio è già in corso. Attendi qualche istante: non serve premere di nuovo.', 'verify');
        else refuse(res, 409, 'IDEMPOTENCY_KEY_REUSED', 'Il documento è cambiato rispetto a un invio precedente: rigenera il PDF e riprova. Nessun messaggio è stato inviato.', 'after-review');
        return;
      }
      if (resendResponse.status >= 500 || resendResponse.status === 429) {
        refuse(res, 503, 'EMAIL_PROVIDER_UNAVAILABLE', 'Il servizio email non è disponibile. Nessun messaggio è stato accettato: riprova più tardi.', 'safe');
      } else {
        refuse(res, 502, 'EMAIL_REJECTED', 'Il servizio email non ha accettato il messaggio. Nessun messaggio è stato inviato.', 'safe');
      }
      return;
    }
    const accepted = await resendResponse.json().catch(() => null) as { id?: unknown } | null;
    const messageId = typeof accepted?.id === 'string' && /^[\w-]{1,100}$/.test(accepted.id) ? accepted.id : undefined;
    const record = await recordDelivery(dataApiUrl, token, { ...delivery, provider: 'resend', provider_message_id: messageId ?? null }, log);
    const result = { sent: true, status: 'accepted', deliveryStatus: 'accepted', record, recipient, ...reference, ...revision, ...(messageId ? { messageId } : {}) };
    complete(dedupeKey, result);
    res.status(200).json(result);
  } catch (error) {
    log.error('request_failed', { error: error instanceof Error ? error.name : 'unknown' });
    refuse(res, 500, 'SEND_FAILED', 'Errore durante la preparazione dell’invio. Nessun messaggio è stato inviato.', 'safe');
  }
  finally {
    if (claimedKey) release(claimedKey);
  }
}
