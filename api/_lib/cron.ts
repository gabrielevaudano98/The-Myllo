// Shared by the scheduled routes (api/cron/*): who may call them, and their only way into the database.
import { timingSafeEqual } from 'node:crypto';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from './limits.ts';

export type CronRequest = { method?: string; headers: Record<string, string | string[] | undefined> };
export type CronResponse = { status: (code: number) => CronResponse; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

/** Vercel sends CRON_SECRET as a Bearer token on every scheduled GET. */
export function isCronCall(req: CronRequest, secret: string): boolean {
  const auth = req.headers.authorization;
  if (req.method !== 'GET' || typeof auth !== 'string') return false;
  const left = Buffer.from(auth);
  const right = Buffer.from(`Bearer ${secret}`);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Fixed query on Neon SQL-over-HTTP as myllo_maintenance. `null` = the function does not exist yet. */
export async function maintenanceCall(databaseUrl: string, query: string, params: unknown[] = []): Promise<unknown> {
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
