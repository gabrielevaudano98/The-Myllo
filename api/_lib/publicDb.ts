// Database access for the customer area (#57, ADR 0013 §6). Server only.
// Connects with the dedicated login role myllo_public (PUBLIC_DATABASE_URL) through Neon SQL-over-HTTP,
// like the delivery webhook and the attachments maintenance call: no Data API, no JWT, no user session.
// That role can only EXECUTE the three functions of the unexposed schema myllo_public_api; the queries
// below are fixed literals and every value travels as a bind parameter.
import { createHmac } from 'node:crypto';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from './limits.ts';

export type PublicStatus = 'ok' | 'not_found' | 'superseded' | 'rate_limited' | 'invalid' | 'already_decided';
export type PublicResult = { status: PublicStatus } & Record<string, unknown>;

const QUERIES = {
  get_quote: 'SELECT myllo_public_api.get_quote($1, $2) AS r',
  mark_opened: 'SELECT myllo_public_api.mark_opened($1, $2) AS r',
  respond: 'SELECT myllo_public_api.respond($1, $2, $3, $4, $5, $6, $7, $8) AS r',
} as const;
export type PublicFunction = keyof typeof QUERIES;

export interface PublicDbConfig { databaseUrl: string; ipSecret: string }

/** Both variables are required: without them the area is "not configured" (503), never half open. */
export function publicDbConfig(env: Record<string, string | undefined> = process.env): PublicDbConfig | null {
  const databaseUrl = env.PUBLIC_DATABASE_URL;
  const ipSecret = env.PUBLIC_IP_HMAC_SECRET;
  if (!databaseUrl || !ipSecret || ipSecret.length < 16) return null;
  try {
    if (!/^postgres(ql)?:$/.test(new URL(databaseUrl).protocol)) return null;
  } catch {
    return null;
  }
  return { databaseUrl, ipSecret };
}

/** The IP is never stored or logged: only HMAC(secret, ip), so it cannot be reversed by brute force (R-15). */
export function ipHmac(secret: string, ip: string | null): string | null {
  if (!ip) return null;
  return createHmac('sha256', secret).update(ip).digest('hex');
}

/** Client address as Vercel reports it (first hop of x-forwarded-for, then x-real-ip). */
export function clientIp(headers: Record<string, string | string[] | undefined>): string | null {
  const first = (name: string) => {
    const value = headers[name];
    return (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim() || null;
  };
  const ip = first('x-vercel-forwarded-for') ?? first('x-forwarded-for') ?? first('x-real-ip');
  return ip && ip.length <= 64 ? ip : null;
}

/** Calls one public function and returns its JSON status object. Throws only on transport/database failure. */
export async function callPublic(config: PublicDbConfig, fn: PublicFunction, params: readonly unknown[]): Promise<PublicResult> {
  const response = await fetchWithTimeout(`https://${new URL(config.databaseUrl).hostname}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': config.databaseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERIES[fn], params }),
  }, DATA_API_TIMEOUT_MS);
  if (!response.ok) throw new Error(`sql_status_${response.status}`);
  const result = await response.json() as { rows?: Array<{ r?: unknown }> };
  let value = result.rows?.[0]?.r;
  if (typeof value === 'string') value = JSON.parse(value);
  if (!value || typeof value !== 'object' || typeof (value as { status?: unknown }).status !== 'string') throw new Error('sql_unexpected_result');
  return value as PublicResult;
}
