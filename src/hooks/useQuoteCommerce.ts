// Data of the commercial slots of the quote editor (P3-A): state chip, «modifiche non inviate»,
// revisions, email deliveries and the customer link. Built on the Home data (useCommercialData:
// server snapshot kept on the device + queued changes), so it works offline and renders nothing
// (null) on a server without migration 0005. Components stay presentational.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClientInfo, CompanySettings, Quote } from '../../types';
import { useCommercialData } from './useCommercialData';
import { cacheEntities, getEntity, listEntities } from '../services/localStore';
import { scheduleSync } from '../services/offline';
import { REVISION_KIND, stageFinalizeQuote, stageTransition, STATUS_KIND, type LocalRevision } from '../services/outbox/revisionOps';
import { releaseBlockedShares, stageShare, waitForShare, type ShareActivation } from '../services/outbox/shareOps';
import { stageFollowUp } from '../services/outbox/followUpOps';
import { keepRevisionPdf } from '../services/revisionPdf';
import { getRevision, listRevisions, type RevisionSummary } from '../services/remote/revisions';
import { isSharesUnavailable, sharesApi } from '../services/remote/shares';
import { publicPageReady } from '../services/remote/publicPage';
import { agreementsApi, isAgreementsUnavailable } from '../services/remote/agreements';
import { AGREEMENT_VERSION, linkRequirements } from '../domain/clientLinkRules';
import { generateShareToken, shareTokenHash, shareUrl } from '../services/shareLinks';
import { statusView, type QuoteStatusRecord, type QuoteStatusView, type RejectReason, type TransitionAction } from '../domain/quoteLifecycle';
import { quoteContentKey, quoteSnapshot, type SendChannel } from '../domain/revisionSnapshot';
import { toDeliveryEvents, type DeliveryEvent } from '../domain/delivery';
import { followUpIn } from '../domain/followUp';
import { quotePricing } from '../domain/quote';
import type { QuoteRevisionItem } from '../components/QuoteRevisions';
import { logger } from '../services/logger';

const SENT_KEY_KIND = 'quoteSentKey';
const LINKS_FLAG = 'myllo.clientLinks';
const AGREEMENT_FLAG = 'myllo.dataAgreement';

interface SentKey { revisionId: string; key: string }

const readLinksFlag = () => { try { return globalThis.localStorage?.getItem(LINKS_FLAG) === '1'; } catch { return false; } };
const writeLinksFlag = (on: boolean) => { try { globalThis.localStorage?.setItem(LINKS_FLAG, on ? '1' : '0'); } catch { /* private mode */ } };

const agreementKey = (workspaceId: string | null) => `${workspaceId ?? ''}:${AGREEMENT_VERSION}`;
const readAgreementFlag = (workspaceId: string | null) => { try { return !!workspaceId && globalThis.localStorage?.getItem(AGREEMENT_FLAG) === agreementKey(workspaceId); } catch { return false; } };
const writeAgreementFlag = (workspaceId: string | null, on: boolean) => {
  try {
    if (on) globalThis.localStorage?.setItem(AGREEMENT_FLAG, agreementKey(workspaceId));
    else globalThis.localStorage?.removeItem(AGREEMENT_FLAG);
  } catch { /* private mode */ }
};

/** Label of the VAT basis of a sent revision, from its own totals (never from the working copy). */
export function revisionVatLabel(totals: { net?: number | null; gross?: number | null; vat?: number | null }, forfettario = false): string {
  if (typeof totals.gross === 'number' && typeof totals.vat === 'number' && totals.vat > 0) return 'IVA inclusa';
  return forfettario ? 'senza IVA (forfettario)' : 'IVA esclusa';
}

export function toRevisionItem(row: RevisionSummary | (LocalRevision & { totals?: undefined }), forfettario = false): QuoteRevisionItem | null {
  if ('totals' in row && row.totals) {
    const r = row as RevisionSummary;
    return { id: r.id, revisionNo: r.revisionNo, sentAt: r.sentAt, channel: r.channel, printedRef: r.printedRef, numberPending: r.numberPending,
      netCents: Number(r.totals.net ?? 0), grossCents: typeof r.totals.gross === 'number' ? r.totals.gross : null,
      vatLabel: revisionVatLabel(r.totals, forfettario), hasStoredPdf: r.hasStoredPdf };
  }
  const l = row as LocalRevision;
  if (l.revisionNo == null) return null;
  return { id: l.id, revisionNo: l.revisionNo, sentAt: l.sentAt, channel: l.channel, printedRef: l.printedRef, numberPending: l.numberPending,
    netCents: l.netCents, grossCents: l.grossCents, vatLabel: revisionVatLabel({ net: l.netCents, gross: l.grossCents, vat: l.grossCents == null ? null : l.grossCents - l.netCents }, forfettario),
    hasStoredPdf: false };
}

export interface QuoteCommerceInput {
  quote: Quote;
  client: ClientInfo;
  company: CompanySettings;
  userId: string | null;
  workspaceId: string | null;
  /** false (fixtures, tests without a session) reads nothing. */
  enabled?: boolean;
}

export function useQuoteCommerce({ quote, client, company, userId, workspaceId, enabled = true }: QuoteCommerceInput) {
  const { data, reload } = useCommercialData(userId, workspaceId, enabled && !!userId);
  const record = (data?.records.get(quote.id) ?? null) as QuoteStatusRecord | null;
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // Revisions known on this device (sent from here, confirmed or still queued).
  const [local, setLocal] = useState<LocalRevision[]>([]);
  const readLocal = useCallback(async () => {
    if (!userId || !enabled) return;
    const rows = await listEntities<LocalRevision>(REVISION_KIND, userId, { parent: quote.id }).catch(() => []);
    setLocal(rows.map(r => r.value).sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)));
  }, [userId, enabled, quote.id]);
  useEffect(() => {
    void readLocal();
    window.addEventListener('myllo:queue', readLocal);
    return () => window.removeEventListener('myllo:queue', readLocal);
  }, [readLocal]);

  // A refused link must not hold back the later changes of its quote.
  useEffect(() => {
    if (!userId || !enabled || !online) return;
    void releaseBlockedShares(userId).then(released => { if (released) scheduleSync(userId); })
      .catch(error => logger.warn('quote.release_shares_failed', { error }));
  }, [userId, enabled, online]);

  // «Modifiche non inviate»: content key of the last sent revision, cached per quote.
  const [sentKey, setSentKey] = useState<SentKey | null>(null);
  const lastSentId = record?.lastSentRevisionId ?? null;
  useEffect(() => {
    if (!userId || !enabled || !lastSentId) { setSentKey(null); return; }
    let active = true;
    void (async () => {
      const cached = await getEntity<SentKey>(SENT_KEY_KIND, quote.id, userId).catch(() => null);
      if (cached?.value.revisionId === lastSentId) { if (active) setSentKey(cached.value); return; }
      if (!navigator.onLine) return;
      try {
        const detail = await getRevision(lastSentId);
        if (!detail || !active) return;
        const value = { revisionId: lastSentId, key: quoteContentKey(detail.quoteSnapshot) };
        setSentKey(value);
        await cacheEntities(SENT_KEY_KIND, [{ id: quote.id, value, parent: quote.id }], userId);
      } catch (error) { logger.warn('quote.sent_key_failed', { error }); }
    })();
    return () => { active = false; };
  }, [userId, enabled, quote.id, lastSentId]);
  const workingKey = useMemo(() => sentKey ? quoteContentKey(quoteSnapshot(quote)) : null, [sentKey, quote]);
  const unsentChanges = !!sentKey && sentKey.revisionId === lastSentId && workingKey !== sentKey.key;

  const lastLocal = local.find(r => r.id === lastSentId);
  const lastSentRevisionNo = record?.lastSentRevisionNo ?? lastLocal?.revisionNo ?? undefined;
  const view: QuoteStatusView | null = data
    ? statusView({ ...(record ?? { quoteId: quote.id, status: 'draft' }), lastSentRevisionNo: lastSentRevisionNo ?? null }, { unsentChanges })
    : null;

  // Customer area (0008): probed once online, remembered for offline use.
  const [linkReady, setLinkReady] = useState(readLinksFlag);
  const [agreed, setAgreed] = useState(() => readAgreementFlag(workspaceId));
  useEffect(() => {
    if (!enabled || !userId || !online || !data) return;
    let active = true;
    // Links need the database (0008, 0013) and the public page switched on (server variables).
    void (async () => {
      try {
        await sharesApi.listActivity(quote.id);
        const ready = await publicPageReady();
        const accepted = ready && workspaceId ? await agreementsApi.current(workspaceId) !== null : false;
        if (!active || ready === null) return;
        setLinkReady(ready); writeLinksFlag(ready);
        if (ready) { setAgreed(accepted); writeAgreementFlag(workspaceId, accepted); }
      } catch (error) {
        if (!active) return;
        if (isSharesUnavailable(error) || isAgreementsUnavailable(error)) { setLinkReady(false); writeLinksFlag(false); }
      }
    })();
    return () => { active = false; };
  }, [enabled, userId, workspaceId, online, quote.id, data === null]); // eslint-disable-line react-hooks/exhaustive-deps

  /** What the company still has to do before a link can be created; null when nothing (or links are off). */
  const linkSetup = linkReady ? linkRequirements(company, quote, agreed) : null;
  const linkAvailable = linkReady && !linkSetup;
  const agreementAccepted = useCallback(() => { setAgreed(true); writeAgreementFlag(workspaceId, true); }, [workspaceId]);

  // Revision list: loaded only when the disclosure opens.
  const [remote, setRemote] = useState<RevisionSummary[] | 'loading' | 'offline' | 'error' | null>(null);
  const loadRevisions = useCallback(() => {
    if (!navigator.onLine) { setRemote('offline'); return; }
    setRemote('loading');
    listRevisions(quote.id).then(setRemote, () => setRemote('error'));
  }, [quote.id]);
  const forfettario = quote.pricing?.vat.mode === 'forfettario';
  const revisions = useMemo((): QuoteRevisionItem[] | 'loading' | 'offline' | 'error' | null => {
    const mine = local.map(r => toRevisionItem(r, forfettario)).filter((r): r is QuoteRevisionItem => !!r);
    if (Array.isArray(remote)) {
      const ids = new Set(remote.map(r => r.id));
      return [...mine.filter(r => !ids.has(r.id)), ...remote.map(r => toRevisionItem(r, forfettario)!)].sort((a, b) => b.revisionNo - a.revisionNo);
    }
    if (remote === 'offline' && mine.length) return mine;
    return remote;
  }, [local, remote, forfettario]);
  const revisionCount = Math.max(local.filter(r => r.revisionNo != null || r.pending).length, lastSentRevisionNo ?? 0);

  const deliveries: DeliveryEvent[] | null = useMemo(() => {
    const rows = (data?.deliveries ?? []).filter(row => row.quote_id === quote.id);
    return rows.length ? toDeliveryEvents(rows, client.email ?? '') : null;
  }, [data, quote.id, client.email]);

  const changing = useRef(false);
  const transition = useCallback(async (action: TransitionAction, reason?: RejectReason) => {
    if (!userId || changing.current) return;
    changing.current = true;
    try {
      await stageTransition({ quoteId: quote.id, action, ...(reason ? { reason } : {}) }, record, userId);
      if (navigator.onLine) scheduleSync(userId);
      await reload();
    } finally { changing.current = false; }
  }, [userId, quote.id, record, reload]);

  /**
   * Record that the document left the device («Sì, l'ho mandato»). Optional link token queued with it.
   * `pdf`: the exact file that was shared or downloaded, kept with the revision (#56, works offline).
   */
  const finalize = useCallback(async (channel: SendChannel, link?: { shareId: string; token: string }, pdf?: Blob) => {
    if (!userId) throw new Error('Sessione non disponibile.');
    const breakdown = quotePricing(quote);
    const vat = breakdown.explicit && breakdown.vatCents !== null ? { vatCents: breakdown.vatCents, grossCents: breakdown.grossCents } : null;
    const { payload } = await stageFinalizeQuote({
      id: crypto.randomUUID(), quote, client, company, channel, sentAt: new Date().toISOString(),
      validityDays: quote.pricing?.validityDays, vat,
    }, userId);
    await cacheEntities(SENT_KEY_KIND, [{ id: quote.id, value: { revisionId: payload.id, key: quoteContentKey(payload.quoteSnapshot) }, parent: quote.id }], userId).catch(() => false);
    if (link) await stageShare({ shareId: link.shareId, quoteId: quote.id, revisionId: payload.id, tokenHash: await shareTokenHash(link.token) }, userId);
    if (pdf) await keepRevisionPdf({ revisionId: payload.id, quoteId: quote.id, pdf, userId });
    if (navigator.onLine) scheduleSync(userId);
    await Promise.all([reload(), readLocal()]);
    return payload;
  }, [userId, quote, client, company, reload, readLocal]);

  /** Whether the link just queued works for the customer: the server has the last word. */
  const linkActivation = useCallback((shareId: string): Promise<ShareActivation> =>
    userId ? waitForShare(shareId, userId) : Promise.resolve({ state: 'pending' as const }), [userId]);

  /** The server recorded the email revision itself (send-quote): only the device copy of the state changes. */
  const markEmailSent = useCallback(async (revisionId: string, sentAt = new Date().toISOString()) => {
    if (!userId) return;
    const value: QuoteStatusRecord = { ...(record ?? {}), quoteId: quote.id, status: 'sent', lastSentRevisionId: revisionId, lastSentAt: sentAt, statusChangedAt: sentAt, rejectReason: null, archivedAt: null };
    await cacheEntities(STATUS_KIND, [{ id: quote.id, value, parent: quote.id }], userId).catch(() => false);
    await cacheEntities(SENT_KEY_KIND, [{ id: quote.id, value: { revisionId, key: quoteContentKey(quoteSnapshot(quote)) }, parent: quote.id }], userId).catch(() => false);
    await reload();
  }, [userId, record, quote, reload]);

  /** A new link token for this device; the share is created on the server only once the send is confirmed. */
  const newLink = useCallback(() => {
    const token = generateShareToken();
    return { shareId: crypto.randomUUID(), token, url: shareUrl(location.origin, token) };
  }, []);

  /**
   * Email with the customer link: the revision is recorded first (same id that send-quote records
   * again, idempotently), then its link is created. Any failure → the email goes without a link.
   */
  const prepareEmail = useCallback(async (): Promise<{ revisionId: string; shareUrl?: string }> => {
    const revisionId = crypto.randomUUID();
    if (!linkAvailable || !navigator.onLine) return { revisionId };
    try {
      const breakdown = quotePricing(quote);
      const vat = breakdown.explicit && breakdown.vatCents !== null ? { vatCents: breakdown.vatCents, grossCents: breakdown.grossCents } : null;
      const { buildRevision } = await import('../domain/revisionSnapshot');
      const { recordRevision } = await import('../services/remote/revisions');
      await recordRevision(buildRevision({ id: revisionId, quote, client, company, channel: 'email', sentAt: new Date().toISOString(), validityDays: quote.pricing?.validityDays, vat }));
      const link = newLink();
      await sharesApi.createShare({ revisionId, shareId: link.shareId, tokenHash: await shareTokenHash(link.token) });
      return { revisionId, shareUrl: link.url };
    } catch (error) {
      logger.warn('quote.email_link_failed', { error });
      return { revisionId };
    }
  }, [linkAvailable, quote, client, company, newLink]);

  const remindOn = useCallback(async (on: string) => {
    if (!userId) return;
    await stageFollowUp(quote.id, on, userId);
    await reload();
  }, [userId, quote.id, reload]);
  const remindLater = useCallback((days: 3 | 7) => void remindOn(followUpIn(days)), [remindOn]);

  return {
    available: data !== null, followUpAvailable: !!data?.followUpAvailable, view, record, online, linkAvailable, linkSetup, agreementAccepted, revisions, revisionCount, loadRevisions, deliveries,
    transition, finalize, linkActivation, markEmailSent, newLink, prepareEmail, remindLater, remindOn, reload,
  };
}
