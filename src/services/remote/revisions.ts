// Data API adapter for sent revisions and commercial state (#52, #56; migration 0005).
// Writes go only through the SECURITY DEFINER RPCs (the tables have no write grants):
//   myllo_record_revision, myllo_transition_quote, myllo_attach_revision_pdf (0015). Reads are plain selects under RLS.
// Errors are thrown unchanged (with the HTTP status) so offline.ts can classify them
// (domain/syncRetry); the helpers below recognise the 0005-specific codes.
import { dataApi } from '../../integrations/neon/client';
import type { RevisionPayload, RevisionTotals, SendChannel } from '../../domain/revisionSnapshot';
import { isQuoteStatus, isRejectReason, type QuoteStatusRecord, type RejectReason, type TransitionAction } from '../../domain/quoteLifecycle';

/** Minimal PostgREST-style client (the Neon Data API client, or a test double). */
type Row = Record<string, unknown>;
interface Result<T> { data: T | null; error: unknown; status?: number }
interface Query<T> extends PromiseLike<Result<T>> {
  select(columns?: string): Query<T>;
  eq(column: string, value: unknown): Query<T>;
  in(column: string, values: readonly unknown[]): Query<T>;
  order(column: string, options?: { ascending?: boolean }): Query<T>;
  limit(count: number): Query<T>;
  maybeSingle(): PromiseLike<Result<T>>;
}
export interface RevisionsClient {
  from(table: string): Query<Row[] | Row>;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result<Row>>;
}

/** SQLSTATE of public.myllo_quote_schema_guard: an older build tried to save over a newer document. */
export const SCHEMA_DOWNGRADE_CODE = 'MY426';
/** SQLSTATE of a transition the server refuses (not allowed, or revision no longer the last sent). */
export const TRANSITION_REFUSED_CODE = 'MY409';

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;
const messageOf = (error: unknown): string => String((error as { message?: unknown } | null)?.message ?? '');
export const isSchemaDowngrade = (error: unknown) => codeOf(error) === SCHEMA_DOWNGRADE_CODE || messageOf(error) === 'MYLLO_SCHEMA_DOWNGRADE';
export const isRevisionSuperseded = (error: unknown) => codeOf(error) === TRANSITION_REFUSED_CODE && messageOf(error) === 'MYLLO_REVISION_SUPERSEDED';
export const isTransitionRefused = (error: unknown) => codeOf(error) === TRANSITION_REFUSED_CODE;
/** Table or function missing: the server does not have 0005 yet (PostgREST / PostgreSQL codes). */
export const isRevisionsUnavailable = (error: unknown) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(String(codeOf(error)));

function failure(result: { error: unknown; status?: number }) {
  const { error, status } = result;
  if (typeof status !== 'number' || status < 100 || status > 599) return error;
  return { ...(error && typeof error === 'object' ? error : { message: String(error) }), status };
}

export interface RecordedRevision {
  id: string;
  revisionNo: number;
  diverged: boolean;
  numberPending: boolean;
  quoteNumber: string | null;
  sentAt: string;
  replayed: boolean;
}

export interface TransitionResult extends QuoteStatusRecord { replayed: boolean }

/** Row of the revision list: no snapshots (they are loaded only when a revision is opened). */
export interface RevisionSummary {
  id: string;
  quoteId: string;
  revisionNo: number;
  channel: SendChannel;
  printedRef: string;
  numberPending: boolean;
  diverged: boolean;
  totals: RevisionTotals;
  hasStoredPdf: boolean;
  validUntil: string | null;
  sentAt: string;
  createdBy: string;
}

export interface RevisionDetail extends RevisionSummary {
  quoteSnapshot: Record<string, unknown>;
  clientSnapshot: Record<string, unknown>;
  companySnapshot: Record<string, unknown>;
  renderer: string;
  pdfObjectKey: string | null;
  pdfSha256: string | null;
}

const SUMMARY_COLUMNS = 'id, quote_id, revision_no, channel, printed_ref, number_pending, diverged, totals, pdf_object_key, valid_until, sent_at, created_by';
const STATUS_COLUMNS = 'quote_id, status, valid_until, status_changed_at, status_by, reject_reason, last_sent_revision_id, last_sent_at, archived_at';

const str = (value: unknown): string | null => value == null ? null : String(value);
const rows = (data: unknown): Row[] => Array.isArray(data) ? data as Row[] : [];

const toSummary = (row: Row): RevisionSummary => ({
  id: String(row.id),
  quoteId: String(row.quote_id),
  revisionNo: Number(row.revision_no),
  channel: row.channel as SendChannel,
  printedRef: String(row.printed_ref ?? ''),
  numberPending: !!row.number_pending,
  diverged: !!row.diverged,
  totals: (row.totals && typeof row.totals === 'object' ? row.totals : {}) as RevisionTotals,
  hasStoredPdf: !!row.pdf_object_key,
  validUntil: str(row.valid_until),
  sentAt: String(row.sent_at),
  createdBy: String(row.created_by ?? ''),
});

const toStatus = (row: Row): QuoteStatusRecord => ({
  quoteId: String(row.quote_id),
  status: isQuoteStatus(row.status) ? row.status : 'draft',
  validUntil: str(row.valid_until),
  statusChangedAt: str(row.status_changed_at),
  statusBy: str(row.status_by),
  rejectReason: isRejectReason(row.reject_reason) ? row.reject_reason : null,
  lastSentRevisionId: str(row.last_sent_revision_id),
  lastSentAt: str(row.last_sent_at),
  archivedAt: str(row.archived_at),
});

export function createRevisionsApi(client: RevisionsClient) {
  let available: boolean | null = null;

  return {
    /** Whether the server serves migration 0005. A missing table means no; other failures are thrown. */
    async revisionsAvailable(): Promise<boolean> {
      if (available !== null) return available;
      const result = await client.from('quote_status').select('quote_id').limit(1);
      if (result.error) {
        if (isRevisionsUnavailable(result.error)) return (available = false);
        throw failure(result);
      }
      return (available = true);
    },

    /** Record what was sent. Idempotent for `payload.id`; never refused because the working copy changed. */
    async recordRevision(payload: RevisionPayload): Promise<RecordedRevision> {
      const result = await client.rpc('myllo_record_revision', {
        p_revision_id: payload.id,
        p_quote_id: payload.quoteId,
        p_channel: payload.channel,
        p_printed_ref: payload.printedRef,
        p_quote_snapshot: payload.quoteSnapshot,
        p_totals: payload.totals,
        p_renderer: payload.renderer,
        p_client_snapshot: payload.clientSnapshot,
        p_company_snapshot: payload.companySnapshot,
        p_sent_at: payload.sentAt,
        p_valid_until: payload.validUntil,
        p_pdf_object_key: payload.pdfObjectKey ?? null,
        p_pdf_sha256: payload.pdfSha256 ?? null,
      });
      if (result.error) throw failure(result);
      const row: Row = result.data ?? {};
      return {
        id: String(row.id), revisionNo: Number(row.revision_no), diverged: !!row.diverged, numberPending: !!row.number_pending,
        quoteNumber: row.quote_number == null ? null : String(row.quote_number), sentAt: String(row.sent_at ?? payload.sentAt), replayed: !!row.replayed,
      };
    },

    /**
     * #56: link the uploaded PDF (attachment id = revision id) to its revision, once (0015).
     * Throws unchanged; isRevisionsUnavailable(error) = the server has no 0015 yet.
     */
    async attachRevisionPdf(revisionId: string): Promise<{ pdfObjectKey: string; replayed: boolean }> {
      const result = await client.rpc('myllo_attach_revision_pdf', { p_revision_id: revisionId });
      if (result.error) throw failure(result);
      return { pdfObjectKey: String(result.data?.pdf_object_key ?? ''), replayed: !!result.data?.replayed };
    },

    async transitionQuote(input: { quoteId: string; action: TransitionAction; revisionId?: string | null; reason?: RejectReason | null; eventId?: string | null }): Promise<TransitionResult> {
      const result = await client.rpc('myllo_transition_quote', {
        p_quote_id: input.quoteId,
        p_action: input.action,
        p_revision_id: input.revisionId ?? null,
        p_reason: input.reason ?? null,
        p_event_id: input.eventId ?? null,
      });
      if (result.error) throw failure(result);
      return { ...toStatus(result.data ?? { quote_id: input.quoteId }), replayed: !!result.data?.replayed };
    },

    /** Sent revisions of a quote, newest first. */
    async listRevisions(quoteId: string): Promise<RevisionSummary[]> {
      const result = await client.from('quote_revisions').select(SUMMARY_COLUMNS).eq('quote_id', quoteId).order('revision_no', { ascending: false });
      if (result.error) throw failure(result);
      return rows(result.data).map(toSummary);
    },

    async getRevision(id: string): Promise<RevisionDetail | null> {
      const result = await client.from('quote_revisions')
        .select(`${SUMMARY_COLUMNS}, quote_snapshot, client_snapshot, company_snapshot, renderer, pdf_sha256`).eq('id', id).maybeSingle();
      if (result.error) throw failure(result);
      const row = result.data as Row | null;
      if (!row) return null;
      return {
        ...toSummary(row),
        quoteSnapshot: (row.quote_snapshot ?? {}) as Record<string, unknown>,
        clientSnapshot: (row.client_snapshot ?? {}) as Record<string, unknown>,
        companySnapshot: (row.company_snapshot ?? {}) as Record<string, unknown>,
        renderer: String(row.renderer ?? ''), pdfObjectKey: str(row.pdf_object_key), pdfSha256: str(row.pdf_sha256),
      };
    },

    /** States of the given quotes (absent = draft), with the number of the last sent revision. */
    async getStatuses(quoteIds: readonly string[]): Promise<Map<string, QuoteStatusRecord>> {
      const out = new Map<string, QuoteStatusRecord>();
      if (!quoteIds.length) return out;
      const result = await client.from('quote_status').select(STATUS_COLUMNS).in('quote_id', quoteIds);
      if (result.error) throw failure(result);
      const states = rows(result.data).map(toStatus);
      const sentIds = states.map(row => row.lastSentRevisionId).filter((id): id is string => !!id);
      const numbers = new Map<string, number>();
      if (sentIds.length) {
        const revisions = await client.from('quote_revisions').select('id, revision_no').in('id', sentIds);
        if (revisions.error) throw failure(revisions);
        for (const row of rows(revisions.data)) numbers.set(String(row.id), Number(row.revision_no));
      }
      for (const row of states) out.set(row.quoteId, { ...row, lastSentRevisionNo: row.lastSentRevisionId ? numbers.get(row.lastSentRevisionId) ?? null : null });
      return out;
    },

    /** Forget the cached availability (after a migration or in tests). */
    resetAvailability() { available = null; },
  };
}

export type RevisionsApi = ReturnType<typeof createRevisionsApi>;

/** Adapter bound to the Neon Data API. */
export const revisionsApi: RevisionsApi = createRevisionsApi(dataApi as unknown as RevisionsClient);
export const { recordRevision, attachRevisionPdf, transitionQuote, listRevisions, getRevision, getStatuses, revisionsAvailable } = revisionsApi;
