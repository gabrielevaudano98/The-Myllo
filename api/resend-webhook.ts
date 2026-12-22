import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { errorReason } from './_lib/errorReason.ts';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from './_lib/limits.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';

// The signature covers the exact bytes Resend sent, so the body must not be
// parsed before verification. This file therefore uses Vercel's Web handler
// (`export async function POST(request)`), whose `request.text()` returns the raw
// body; the legacy Node `(req, res)` signature parses JSON before user code runs.

const TOLERANCE_SECONDS = 300;

// Resend event -> delivery status. Anything else is acknowledged and ignored.
const EVENT_STATUS: Record<string, 'delivered' | 'delayed' | 'bounced' | 'complained' | 'failed'> = {
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.suppressed': 'failed',
};

/** Non-personal category of a failure. The provider's free text is never stored: it contains the address. */
export function deliveryReason(type: string, data: { bounce?: { type?: unknown; subType?: unknown } } | undefined): string | null {
  if (type === 'email.suppressed') return 'suppressed';
  if (type !== 'email.bounced') return type === 'email.failed' ? 'other' : null;
  const kind = String(data?.bounce?.type ?? '');
  const sub = String(data?.bounce?.subType ?? '');
  if (/suppress/i.test(sub)) return 'suppressed';
  if (/mailboxfull/i.test(sub)) return 'mailbox_full';
  if (/transient/i.test(kind)) return 'temporary';
  return /permanent/i.test(kind) && /^(general|noemail)?$/i.test(sub) ? 'invalid_address' : 'other';
}

// Fallback used until migration 0009 is applied. Same ranking as the database function:
// accepted < delayed < failed < delivered < bounced < complained, so the final status
// does not depend on the order the events arrive in. Fixed literals, never user input.
const ALLOWED_FROM: Record<string, string[]> = {
  delayed: ['accepted'],
  failed: ['accepted', 'delayed'],
  delivered: ['accepted', 'delayed', 'failed'],
  bounced: ['accepted', 'delayed', 'failed', 'delivered'],
  complained: ['accepted', 'delayed', 'failed', 'delivered', 'bounced'],
};

const APPLY_EVENT_SQL = 'SELECT public.myllo_apply_delivery_event($1, $2, $3, $4, $5::timestamptz) AS outcome';

export const updateSql = (status: string) =>
  'UPDATE public.quote_deliveries SET status = $1, last_event_at = now(), updated_at = now() ' +
  `WHERE provider_message_id = $2 AND status IN (${ALLOWED_FROM[status].map((s) => `'${s}'`).join(', ')})`;

export function verifySvix(secret: string, id: string, timestamp: string, signatureHeader: string, rawBody: string, nowMs = Date.now()): boolean {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest();
  let ok = false;
  for (const part of signatureHeader.split(' ')) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    const given = Buffer.from(sig, 'base64');
    if (given.length === expected.length && timingSafeEqual(given, expected)) ok = true; // keep scanning: no early exit on position
  }
  return ok;
}

type Reply = { status: number; body: Record<string, unknown> };
const json = (status: number, body: Record<string, unknown>): Reply => ({ status, body });

/** Core logic, independent of the HTTP runtime: raw body + header lookup in, status + JSON out. */
export async function handleWebhook(raw: string | null, header: (name: string) => string | null, env: Record<string, string | undefined> = process.env): Promise<Reply> {
  const log = createLogger({ context: { route: 'resend-webhook', requestId: newRequestId() } });
  const secret = env.RESEND_WEBHOOK_SECRET;
  const databaseUrl = env.WEBHOOK_DATABASE_URL;
  if (!secret || !databaseUrl) return json(503, { error: 'Webhook non configurato.' });

  const id = header('svix-id');
  const timestamp = header('svix-timestamp');
  const signature = header('svix-signature');
  if (raw === null || !id || !timestamp || !signature || !verifySvix(secret, id, timestamp, signature, raw)) {
    log.warn('signature_rejected');
    return json(401, { error: 'Firma non valida.' });
  }

  let event: { type?: unknown; created_at?: unknown; data?: { email_id?: unknown; bounce?: { type?: unknown; subType?: unknown } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return json(400, { error: 'Payload non valido.' });
  }
  const type = typeof event.type === 'string' ? event.type : '';
  const status = EVENT_STATUS[type];
  const emailId = event.data?.email_id;
  if (!status || typeof emailId !== 'string' || !/^[\w-]{1,100}$/.test(emailId)) return json(200, { ignored: true });
  const occurredAt = typeof event.created_at === 'string' && !Number.isNaN(Date.parse(event.created_at))
    ? new Date(event.created_at).toISOString() : null;

  const ref = createHash('sha256').update(emailId).digest('hex').slice(0, 8);
  try {
    const host = new URL(databaseUrl).hostname;
    const run = (query: string, params: Array<string | null>) => fetchWithTimeout(`https://${host}/sql`, {
      method: 'POST',
      headers: { 'Neon-Connection-String': databaseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, params }),
    }, DATA_API_TIMEOUT_MS);
    // Deduplicated by the provider's event id (stable across retries).
    let response = await run(APPLY_EVENT_SQL, [id.slice(0, 128), emailId, status, deliveryReason(type, event.data), occurredAt]);
    let fallback = false;
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { code?: unknown } | null;
      if (failure?.code !== '42883') throw new Error(`sql_status_${response.status}`);
      fallback = true; // migration 0009 not applied yet
      response = await run(updateSql(status), [status, emailId]);
      if (!response.ok) throw new Error(`sql_status_${response.status}`);
    }
    const result = await response.json().catch(() => null) as { rowCount?: number; rows?: Array<{ outcome?: unknown }> } | null;
    const outcome = fallback ? (result?.rowCount ? 'applied' : 'ignored') : String(result?.rows?.[0]?.outcome ?? 'unknown');
    log.warn('delivery_event', { type, status, ref, outcome });
    // Unknown message id (not ours / not recorded yet) or duplicate: still 200 so Resend does not retry.
    return json(200, { received: true });
  } catch (error) {
    log.error('delivery_event_failed', { type, status, ref, error: errorReason(error) });
    return json(500, { error: 'Aggiornamento non riuscito.' });
  }
}

const MAX_BODY_BYTES = 1_000_000;

export async function POST(request: Request): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  const raw = declared > MAX_BODY_BYTES ? null : await request.text().catch(() => null);
  const reply = await handleWebhook(raw !== null && raw.length > MAX_BODY_BYTES ? null : raw, (name) => request.headers.get(name));
  return Response.json(reply.body, { status: reply.status });
}
