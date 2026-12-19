// Mail transport selection for send-quote. Files under api/ starting with "_" are not routes on Vercel.
// Production (VERCEL_ENV=production) always uses the real provider and never the simulator.
// VERCEL_ENV unset (legacy/unknown) keeps the previous behaviour: real provider, no restriction.
// Non-production (preview/development) never sends externally unless the recipient is in
// EMAIL_TEST_ALLOWLIST (comma/space separated exact addresses or "@domain"); with no allowlist the simulator is used.
//
// Env: EMAIL_TEST_ALLOWLIST (default empty), EMAIL_TRANSPORT=simulator (force simulator in non-production),
// EMAIL_SIMULATOR_OUTCOME=accept|reject|timeout|retry (default accept; non-production only).

export type MailEnv = Record<string, string | undefined>;
export type TransportKind = 'resend' | 'simulator' | 'blocked';
export type MailOutcome = { ok: true; attempts: number } | { ok: false; code: 'EMAIL_REJECTED' | 'EMAIL_TIMEOUT'; attempts: number };
export type RecordedMessage = { to: string[]; subject: string; attachments: Array<{ filename: string; bytes: number }>; outcome: string };

export const recordedMessages: RecordedMessage[] = [];
export const MAX_ATTEMPTS = 2;

export const isNonProduction = (env: MailEnv) => env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'development';

export function isAllowlisted(address: string, allowlist: string | undefined): boolean {
  const value = address.trim().toLowerCase();
  const at = value.lastIndexOf('@');
  if (at < 1) return false;
  return (allowlist || '').toLowerCase().split(/[\s,;]+/).filter(Boolean)
    .some((entry) => entry.startsWith('@') ? entry.length > 1 && value.slice(at) === entry : value === entry);
}

export function selectTransport(env: MailEnv, recipient: string): TransportKind {
  if (!isNonProduction(env)) return 'resend';
  const allowlist = env.EMAIL_TEST_ALLOWLIST?.trim();
  if (env.EMAIL_TRANSPORT === 'simulator' || !allowlist) return 'simulator';
  return isAllowlisted(recipient, allowlist) ? 'resend' : 'blocked';
}

export async function simulateSend(
  env: MailEnv,
  message: { to: string[]; subject: string; attachments: Array<{ filename: string; content: string }> },
): Promise<MailOutcome> {
  const mode = env.EMAIL_SIMULATOR_OUTCOME || 'accept';
  let attempts = 0;
  let outcome: MailOutcome = { ok: true, attempts: 1 };
  while (attempts < MAX_ATTEMPTS) {
    attempts += 1;
    if (mode === 'reject') outcome = { ok: false, code: 'EMAIL_REJECTED', attempts };
    else if (mode === 'timeout') outcome = { ok: false, code: 'EMAIL_TIMEOUT', attempts };
    else if (mode === 'retry' && attempts === 1) outcome = { ok: false, code: 'EMAIL_TIMEOUT', attempts };
    else outcome = { ok: true, attempts };
    if (outcome.ok || outcome.code === 'EMAIL_REJECTED') break; // only timeouts are retried
  }
  // Metadata only: never keep attachment content.
  recordedMessages.push({
    to: [...message.to], subject: message.subject,
    attachments: message.attachments.map((a) => ({ filename: a.filename, bytes: Math.floor(a.content.length * 3 / 4) })),
    outcome: outcome.ok ? 'accepted' : outcome.code,
  });
  return outcome;
}
