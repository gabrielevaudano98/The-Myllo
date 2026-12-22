// Daily maintenance (ADR 0013 §4, §6). The only Vercel Cron of the project: the Hobby plan allows one
// run per day (docs/SPIKE-004-provider.md §5). Protected by CRON_SECRET (Vercel sends it as a Bearer).
// Runs as myllo_maintenance (MAINTENANCE_DATABASE_URL), which may execute only the maintenance functions.
// Today: expired rate-limit counters and IP HMACs older than 90 days in customer responses.
import { timingSafeEqual } from 'node:crypto';
import { errorReason } from '../_lib/errorReason.ts';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from '../_lib/limits.ts';
import { createLogger, newRequestId } from '../../src/services/logger.ts';

type VercelRequest = { method?: string; headers: Record<string, string | string[] | undefined> };
type VercelResponse = { status: (code: number) => VercelResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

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
    const response = await fetchWithTimeout(`https://${new URL(databaseUrl).hostname}/sql`, {
      method: 'POST',
      headers: { 'Neon-Connection-String': databaseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'SELECT public.myllo_public_maintenance() AS r', params: [] }),
    }, DATA_API_TIMEOUT_MS);
    if (!response.ok) throw new Error(`sql_status_${response.status}`);
    const result = await response.json() as { rows?: Array<{ r?: unknown }> };
    let summary = result.rows?.[0]?.r ?? null;
    if (typeof summary === 'string') summary = JSON.parse(summary);
    log.warn('maintenance_done', { summary });
    res.status(200).json({ status: 'ok', summary });
  } catch (error) {
    log.error('maintenance_failed', { error: errorReason(error) });
    res.status(502).json({ status: 'failed' });
  }
}
