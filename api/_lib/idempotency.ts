// Idempotency for send-quote (#34). The client derives a stable key per
// (quote, document content, recipient, deliberate resend) and reuses it on every
// retry. The server (1) forwards a scoped key to Resend's `Idempotency-Key`
// header (kept 24h, max 256 chars; same key + other payload -> 409
// invalid_idempotent_request; in progress -> 409 concurrent_idempotent_requests)
// and (2) remembers accepted sends in this instance so a duplicate answers
// with the original result without contacting the provider. The instance memory
// is best effort (serverless instances come and go); Resend's key is the
// durable guard across instances.

import { createHash } from 'node:crypto';

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9:._-]{16,128}$/;
export const isValidIdempotencyKey = (value: unknown): value is string => typeof value === 'string' && IDEMPOTENCY_KEY_PATTERN.test(value);

/** Pragmatic address check: one mailbox, no control chars/whitespace/commas, bounded length. */
export const isDeliverableAddress = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@,;<>()"\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(value);

/** Key sent to the provider: bound to the quote and recipient so a client key can never collide across quotes. */
export const providerKey = (clientKey: string, quoteId: string, recipient: string) =>
  `myllo-quote/${createHash('sha256').update(`${clientKey}|${quoteId}|${recipient.toLowerCase()}`).digest('hex')}`;

type Entry = { state: 'inflight' | 'done'; fingerprint: string; expires: number; response?: Record<string, unknown> };
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;
const store = new Map<string, Entry>();

export type Claim =
  | { kind: 'new' }
  | { kind: 'duplicate'; response: Record<string, unknown> }
  | { kind: 'in-progress' }
  | { kind: 'conflict' };

const prune = (now: number) => {
  for (const [key, entry] of store) if (entry.expires <= now) store.delete(key);
  while (store.size >= MAX_ENTRIES) { const oldest = store.keys().next().value; if (oldest === undefined) break; store.delete(oldest); }
};

export function claim(key: string, fingerprint: string, now = Date.now()): Claim {
  prune(now);
  const existing = store.get(key);
  if (existing) {
    if (existing.fingerprint !== fingerprint) return { kind: 'conflict' };
    if (existing.state === 'inflight') return { kind: 'in-progress' };
    return { kind: 'duplicate', response: existing.response ?? {} };
  }
  store.set(key, { state: 'inflight', fingerprint, expires: now + TTL_MS });
  return { kind: 'new' };
}
export const complete = (key: string, response: Record<string, unknown>, now = Date.now()) =>
  { const e = store.get(key); if (e) { e.state = 'done'; e.response = response; e.expires = now + TTL_MS; } };
/** Failure or unknown outcome: forget the claim so a retry (same key) can proceed; the provider key still guards duplicates. */
export const release = (key: string) => { const e = store.get(key); if (e && e.state === 'inflight') store.delete(key); };
export const resetIdempotencyStore = () => store.clear();
