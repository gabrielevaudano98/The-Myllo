// Private attachments (#61, ADR 0013): one function, several `op`s (R-36).
// Authorization is RLS: every row is read or written with the caller's Bearer,
// and an attachment of another company is simply not found. Storage URLs are
// signed only for rows the caller can see; bytes never pass through here.

import { bearerToken, isExpiredToken, rateLimitKey } from './_lib/session.ts';
import { createRateLimiter, fetchWithTimeout, DATA_API_TIMEOUT_MS } from './_lib/limits.ts';
import { errorReason } from './_lib/errorReason.ts';
import { storageConfig, presignPut, presignGet, headObject, deleteObject, GET_EXPIRES_S, type StorageConfig } from './_lib/storage.ts';
import { createLogger, newRequestId } from '../src/services/logger.ts';

type VercelRequest = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const KINDS = ['reference', 'rendering', 'site', 'revision_pdf', 'logo'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RECORD_ID = /^[\w-]{1,100}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SELECT = 'id,object_key,mime,bytes,sha256,status,deleted_at';

// Per-instance burst limit; the persistent per-company limit and quota are in the database (0006).
const limiter = createRateLimiter(120, 60_000);
export const resetRateLimit = limiter.reset;

interface Row { id: string; object_key: string; mime: string; bytes: number; sha256: string; status: 'pending' | 'ready'; deleted_at: string | null }

/** An expected refusal: turned into `{ code, error }` with this status. */
class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
const notFound = () => new Refusal(404, 'NOT_FOUND', 'Allegato non trovato.');
const notConfigured = () => new Refusal(503, 'NOT_CONFIGURED', 'Archivio foto non configurato. Le foto restano su questo dispositivo.');
const invalid = () => new Refusal(400, 'INVALID_REQUEST', 'Richiesta non valida.');

interface Context { token: string; dataApiUrl: string; databaseUrl: string; storage: StorageConfig }

/** Data API call with the caller's own token; database refusals become Refusals (duplicate id returns null). */
async function dataApi(context: Context, query: string, init: { method?: string; body?: unknown } = {}): Promise<Row[] | null> {
  const response = await fetchWithTimeout(`${context.dataApiUrl.replace(/\/$/, '')}/attachments?${query}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: context.token, Accept: 'application/json', 'Content-Type': 'application/json', Prefer: 'return=representation' },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  }, DATA_API_TIMEOUT_MS);
  if (response.ok) return await response.json() as Row[];
  const error = await response.json().catch(() => null) as { code?: string; message?: string } | null;
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  if (code === '23505') return null;
  if (response.status === 401) throw new Refusal(401, 'SESSION_INVALID', 'Sessione non valida o scaduta.');
  if (code === 'PGRST205' || code === '42P01') throw notConfigured(); // migration 0006 not applied
  if (message.includes('myllo_quota_exceeded')) throw new Refusal(409, 'QUOTA_EXCEEDED', 'Spazio foto dell’impresa esaurito.');
  if (message.includes('myllo_rate_limited')) throw new Refusal(429, 'RATE_LIMITED', 'Troppi file in poco tempo: riprova più tardi.');
  if (message.includes('myllo_attachment_pinned')) throw new Refusal(409, 'PINNED', 'Il file fa parte di un preventivo inviato e non si può eliminare.');
  // Also covers a quote saved on the device but not yet synchronized: the client retries later.
  if (message.includes('myllo_parent_not_found')) throw new Refusal(404, 'PARENT_NOT_FOUND', 'Preventivo o cliente non trovato.');
  if (code === '42501') throw notFound();
  if (code.startsWith('23') || code.startsWith('22')) throw invalid();
  throw new Error(`data_api_${response.status}`);
}

async function findRow(context: Context, id: string): Promise<Row> {
  const rows = await dataApi(context, `id=eq.${id}&select=${SELECT}`);
  const row = rows?.[0];
  if (!row || row.deleted_at) throw notFound();
  return row;
}

/** Only the maintenance role may mark a file ready (0006). Neon SQL-over-HTTP, like the delivery webhook. */
async function markReady(databaseUrl: string, row: Row): Promise<boolean> {
  const response = await fetchWithTimeout(`https://${new URL(databaseUrl).hostname}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': databaseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'SELECT 1 WHERE public.myllo_attachment_ready($1::uuid, $2::bigint, $3)', params: [row.id, String(row.bytes), row.sha256] }),
  }, DATA_API_TIMEOUT_MS);
  if (!response.ok) throw new Error(`sql_status_${response.status}`);
  const result = await response.json() as { rows?: unknown[] };
  return !!result.rows?.length;
}

const optionalId = (value: unknown) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !RECORD_ID.test(value)) throw invalid();
  return value;
};
const optionalSize = (value: unknown) => {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 20_000) throw invalid();
  return value as number;
};

async function upload(context: Context, id: string, body: Record<string, unknown>) {
  const { kind, mime, bytes, sha256, caption = '', visibility = 'internal' } = body;
  if (typeof kind !== 'string' || !KINDS.includes(kind)) throw invalid();
  if (typeof mime !== 'string' || !MIME_TYPES.includes(mime) || (kind === 'revision_pdf') !== (mime === 'application/pdf')) {
    throw new Refusal(415, 'TYPE_NOT_ALLOWED', 'Formato non ammesso: usa una foto JPEG, PNG o WebP.');
  }
  if (!Number.isInteger(bytes) || (bytes as number) < 1) throw invalid();
  if ((bytes as number) > MAX_ATTACHMENT_BYTES) throw new Refusal(413, 'TOO_LARGE', 'File troppo grande: il massimo è 10 MB.');
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) throw invalid();
  if (typeof caption !== 'string' || caption.length > 500 || (visibility !== 'client' && visibility !== 'internal')) throw invalid();
  // object_key, status and workspace ownership are decided by the database, never by this body.
  const inserted = await dataApi(context, `select=${SELECT}`, {
    method: 'POST',
    body: {
      id, kind, mime, bytes, sha256, caption, visibility,
      quote_id: optionalId(body.quoteId), client_id: optionalId(body.clientId), workspace_id: optionalId(body.workspaceId),
      width: optionalSize(body.width), height: optionalSize(body.height),
    },
  });
  // Same id again = a resumed upload. It must be visible to the caller and describe the same bytes.
  const row = inserted?.[0] ?? await findRow(context, id);
  if (row.sha256 !== sha256 || row.bytes !== bytes || row.mime !== mime) throw new Refusal(409, 'ID_CONFLICT', 'Esiste già un file diverso con lo stesso identificativo.');
  if (row.status === 'ready') return { id, status: 'ready' as const };
  const put = presignPut(context.storage, row.object_key, { mime, bytes: row.bytes, sha256Base64: Buffer.from(sha256, 'hex').toString('base64') });
  return { id, status: 'pending' as const, upload: put };
}

async function complete(context: Context, id: string) {
  const row = await findRow(context, id);
  if (row.status === 'ready') return { id, status: 'ready' as const };
  const object = await headObject(context.storage, row.object_key);
  if (!object) throw new Refusal(409, 'OBJECT_MISSING', 'Il file non è ancora arrivato: riprova il caricamento.');
  if (object.bytes !== row.bytes || object.mime !== row.mime || object.sha256Base64 !== Buffer.from(row.sha256, 'hex').toString('base64')) {
    await deleteObject(context.storage, row.object_key);
    throw new Refusal(422, 'OBJECT_MISMATCH', 'Il file caricato non corrisponde: riprova il caricamento.');
  }
  if (!await markReady(context.databaseUrl, row)) throw notFound();
  return { id, status: 'ready' as const };
}

async function url(context: Context, id: string) {
  const row = await findRow(context, id);
  if (row.status !== 'ready') throw new Refusal(409, 'NOT_READY', 'Il file è ancora in caricamento.');
  return { id, url: presignGet(context.storage, row.object_key, row.mime), expiresIn: GET_EXPIRES_S };
}

/** Moves to the trash; the maintenance job removes the object later (never a pinned one). */
async function remove(context: Context, id: string) {
  const rows = await dataApi(context, `id=eq.${id}&select=${SELECT}`, { method: 'PATCH', body: { deleted_at: new Date().toISOString() } });
  if (!rows?.length) throw notFound();
  return { id, deleted: true };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const log = createLogger({ context: { route: 'attachments', requestId: newRequestId() } });
  res.setHeader?.('Cache-Control', 'private, no-store');
  try {
    if (req.method !== 'POST') throw new Refusal(405, 'METHOD_NOT_ALLOWED', 'Metodo non supportato.');
    const token = bearerToken(req.headers);
    if (!token) throw new Refusal(401, 'SESSION_REQUIRED', 'Accedi per usare le foto.');
    if (isExpiredToken(token)) throw new Refusal(401, 'SESSION_INVALID', 'Sessione non valida o scaduta.');
    const storage = storageConfig();
    const dataApiUrl = process.env.VITE_NEON_DATA_API_URL;
    const databaseUrl = process.env.MAINTENANCE_DATABASE_URL;
    if (!storage || !dataApiUrl || !databaseUrl) throw notConfigured();

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const { op, id } = body;
    const run = op === 'upload' ? upload : op === 'complete' ? complete : op === 'url' ? url : op === 'delete' ? remove : null;
    if (!run || typeof id !== 'string' || !UUID.test(id)) throw invalid();
    const retryAfter = limiter.take(rateLimitKey(token));
    if (retryAfter) {
      res.setHeader?.('Retry-After', String(retryAfter));
      throw new Refusal(429, 'RATE_LIMITED', 'Troppe richieste: riprova tra poco.');
    }
    res.status(200).json(await run({ token, dataApiUrl, databaseUrl, storage }, id, body));
  } catch (error) {
    if (error instanceof Refusal) {
      res.status(error.status).json({ code: error.code, error: error.message });
      return;
    }
    log.error('request_failed', { error: errorReason(error) });
    res.status(502).json({ code: 'STORAGE_FAILED', error: 'Archivio foto non raggiungibile: riprova.' });
  }
}
