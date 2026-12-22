// Daily maintenance (ADR 0013 §4, §6). The only Vercel Cron of the project: the Hobby plan allows one
// run per day (docs/SPIKE-004-provider.md §5). Protected by CRON_SECRET (Vercel sends it as a Bearer).
// Runs as myllo_maintenance (MAINTENANCE_DATABASE_URL), which may execute only the maintenance functions.
// Does: expired rate-limit counters and IP HMACs older than 90 days in customer responses (0008), then
// deletes from storage the files due for removal (0012; ADR 0013 §4), in bounded batches. Idempotent:
// a key leaves the queue only after the storage confirmed it is gone. Without storage variables or
// without 0012 the file step is skipped.
import { timingSafeEqual } from 'node:crypto';
import { errorReason } from '../_lib/errorReason.ts';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from '../_lib/limits.ts';
import { storageConfig, deleteObject, type StorageConfig } from '../_lib/storage.ts';
import { createLogger, newRequestId } from '../../src/services/logger.ts';

type VercelRequest = { method?: string; headers: Record<string, string | string[] | undefined> };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

export const PURGE_BATCH = 100;
const PARALLEL = 10;

/** Fixed query on Neon SQL-over-HTTP as myllo_maintenance. `null` = the function does not exist yet. */
async function call(databaseUrl: string, query: string, params: unknown[] = []): Promise<unknown> {
  const response = await fetchWithTimeout(`https://${new URL(databaseUrl).hostname}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': databaseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, params }),
  }, DATA_API_TIMEOUT_MS);
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { code?: unknown } | null;
    if (error?.code === '42883') return null;
    throw new Error(`sql_status_${response.status}`);
  }
  const result = await response.json() as { rows?: Array<{ r?: unknown }> };
  const value = result.rows?.[0]?.r ?? null;
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function purgeFiles(databaseUrl: string, storage: StorageConfig) {
  const keys = await call(databaseUrl, 'SELECT public.myllo_attachment_purge_claim($1) AS r', [PURGE_BATCH]);
  if (!Array.isArray(keys)) return { status: 'unavailable' };
  const deleted: string[] = [];
  const failed: string[] = [];
  for (let i = 0; i < keys.length; i += PARALLEL) {
    await Promise.all(keys.slice(i, i + PARALLEL).map(async (key: unknown) => {
      // deleteObject treats «not found» as done and refuses anything that is not a server-generated key.
      try { await deleteObject(storage, String(key)); deleted.push(String(key)); }
      catch { failed.push(String(key)); }
    }));
  }
  if (keys.length) await call(databaseUrl, 'SELECT public.myllo_attachment_purge_done($1::jsonb, $2::jsonb) AS r', [JSON.stringify(deleted), JSON.stringify(failed)]);
  return { status: 'ok', deleted: deleted.length, failed: failed.length };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const log = createLogger({ context: { route: 'cron-maintenance', requestId: newRequestId() } });
  res.setHeader?.('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  const databaseUrl = process.env.MAINTENANCE_DATABASE_URL;
  if (!secret || !databaseUrl) {
    res.status(503).json({ status: 'not_configured' });
    return;
  }
  const auth = req.headers.authorization;
  if (req.method !== 'GET' || typeof auth !== 'string' || !safeEqual(auth, `Bearer ${secret}`)) {
    res.status(401).json({ status: 'unauthorized' });
    return;
  }
  try {
    const summary = await call(databaseUrl, 'SELECT public.myllo_public_maintenance() AS r');
    const storage = storageConfig();
    const files = storage ? await purgeFiles(databaseUrl, storage) : { status: 'not_configured' };
    log.warn('maintenance_done', { summary, files });
    res.status(200).json({ status: 'ok', summary, files });
  } catch (error) {
    log.error('maintenance_failed', { error: errorReason(error) });
    res.status(502).json({ status: 'failed' });
  }
}
