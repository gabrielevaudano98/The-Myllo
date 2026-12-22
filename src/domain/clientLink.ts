// What the professional sees about the customer link of a quote (#57): pure summary of the shares and
// responses returned by myllo_quote_client_activity. A share of an older revision no longer shows the
// document (the server answers «superseded»), so link state and «Aperto il» refer to the current one.
import type { QuoteShare } from '../../types.ts';

export interface LinkResponse {
  id: string;
  revisionId: string;
  kind: 'accept' | 'reject' | 'question';
  signerName?: string;
  message?: string;
  rejectReason?: string;
  createdAt: string;
}

export type ClientLinkState =
  | { kind: 'active'; expiresAt: string }
  | { kind: 'superseded' }
  | { kind: 'revoked'; at: string }
  | { kind: 'expired'; at: string }
  | { kind: 'none' };

export interface ClientLinkSummary {
  link: ClientLinkState;
  /** Every link that still answers (also of an older revision): «Revoca link» revokes them all. */
  liveShareIds: string[];
  firstOpenedAt?: string;
  lastOpenedAt?: string;
  openCount: number;
  /** Newest first; `older` = answer to a version that was later replaced. */
  responses: (LinkResponse & { older: boolean })[];
}

const time = (iso: string | undefined) => Date.parse(iso ?? '') || 0;
const latest = (values: (string | undefined)[]) => values.filter((v): v is string => !!v).sort((a, b) => time(b) - time(a))[0];

/** null = no link was ever created and nobody answered: nothing to show. */
export function summarizeClientLink(
  shares: readonly QuoteShare[], responses: readonly LinkResponse[], currentRevisionId: string | null, now: number = Date.now(),
): ClientLinkSummary | null {
  if (!shares.length && !responses.length) return null;
  const isCurrent = (revisionId: string) => !currentRevisionId || revisionId === currentRevisionId;
  const live = shares.filter(s => !s.revokedAt && time(s.expiresAt) > now);
  const current = shares.filter(s => isCurrent(s.revisionId));
  const active = live.filter(s => isCurrent(s.revisionId));
  let link: ClientLinkState = { kind: 'none' };
  if (active.length) link = { kind: 'active', expiresAt: latest(active.map(s => s.expiresAt))! };
  else if (live.length) link = { kind: 'superseded' };
  else {
    const revokedAt = latest(current.map(s => s.revokedAt));
    const expiredAt = latest(current.filter(s => !s.revokedAt).map(s => s.expiresAt));
    if (expiredAt && time(expiredAt) > time(revokedAt)) link = { kind: 'expired', at: expiredAt };
    else if (revokedAt) link = { kind: 'revoked', at: revokedAt };
    else if (shares.length) link = { kind: 'superseded' };
  }
  const opened = current.map(s => s.firstViewedAt).filter((v): v is string => !!v).sort((a, b) => time(a) - time(b));
  return {
    link,
    liveShareIds: live.map(s => s.id),
    ...(opened.length ? { firstOpenedAt: opened[0], lastOpenedAt: latest(current.map(s => s.lastViewedAt)) ?? opened[0] } : {}),
    openCount: current.reduce((sum, s) => sum + (s.viewCount || 0), 0),
    responses: [...responses].sort((a, b) => time(b.createdAt) - time(a.createdAt)).map(r => ({ ...r, older: !isCurrent(r.revisionId) })),
  };
}
