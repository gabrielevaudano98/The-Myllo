// Data API adapter for the Home «Da fare» (#64, #66): follow-up RPC (migration 0011) and the plain
// reads under RLS it needs (states, totals of the last sent revisions, email deliveries).
import { dataApi } from '../../integrations/neon/client';
import { isQuoteStatus, isRejectReason } from '../../domain/quoteLifecycle';
import type { CommercialRecord } from '../../domain/commercialStats';
import type { DeliveryRow } from '../../domain/delivery';

type Row = Record<string, unknown>;
interface Result { data: unknown; error: unknown; status?: number }
interface Query extends PromiseLike<Result> {
  select(columns?: string): Query;
  eq(column: string, value: unknown): Query;
  in(column: string, values: readonly unknown[]): Query;
  gte(column: string, value: unknown): Query;
  order(column: string, options?: { ascending?: boolean }): Query;
  limit(count: number): Query;
}
export interface CommercialClient {
  from(table: string): Query;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
}

export interface CommercialSnapshot {
  records: CommercialRecord[];
  deliveries: DeliveryRow[];
  /** false = server without 0011: no reminder controls. */
  followUpAvailable: boolean;
  /** false = server without 0018: a follow-up cannot be given to a person. */
  followUpAssignable?: boolean;
}

const STATUS_COLUMNS = 'quote_id, status, valid_until, status_changed_at, status_by, reject_reason, last_sent_revision_id, last_sent_at, archived_at';
const MISSING = ['PGRST202', 'PGRST204', 'PGRST205', '42703', '42P01', '42883'];
const missing = (error: unknown) => MISSING.includes(String((error as { code?: unknown } | null)?.code));
const rows = (result: Result): Row[] => {
  if (!result.error) return Array.isArray(result.data) ? result.data as Row[] : [];
  const { error, status } = result;
  throw typeof status === 'number' && error && typeof error === 'object' ? { ...error, status } : error;
};
const str = (value: unknown): string | null => value == null ? null : String(value);

export function createCommercialApi(client: CommercialClient) {
  return {
    async setFollowUp(quoteId: string, on: string | null, snoozed: boolean): Promise<void> {
      rows(await client.rpc('myllo_set_follow_up', { p_quote_id: quoteId, p_follow_up_on: on, p_snoozed: snoozed }));
    },

    async assignFollowUp(quoteId: string, assignee: string | null): Promise<void> {
      const result = await client.rpc('myllo_assign_follow_up', { p_quote_id: quoteId, p_assignee: assignee });
      // The reminder itself is saved: a server without 0018 only does not know who makes the call.
      if (result.error && missing(result.error)) return;
      rows(result);
    },

    /** null = the server does not keep commercial states yet (no 0005). */
    async snapshot(workspaceId: string | null, now: Date = new Date()): Promise<CommercialSnapshot | null> {
      const states = (columns: string) => {
        const query = client.from('quote_status').select(columns);
        return (workspaceId ? query.eq('workspace_id', workspaceId) : query).order('status_changed_at', { ascending: false }).limit(1000);
      };
      // Email deliveries do not depend on the states: asked at the same time (#58 C2).
      const since = new Date(now.getTime() - 90 * 86_400_000).toISOString();
      const deliveryRead = Promise.resolve(client.from('quote_deliveries').select('id, quote_id, status, delivery_reason, created_at, last_event_at')
        .gte('created_at', since).order('created_at', { ascending: false }).limit(1000));
      deliveryRead.catch(() => undefined);
      let followUpAvailable = true;
      let followUpAssignable = true;
      let result = await states(`${STATUS_COLUMNS}, follow_up_on, follow_up_snoozed, follow_up_assignee`);
      if (result.error && missing(result.error)) {
        followUpAssignable = false;
        result = await states(`${STATUS_COLUMNS}, follow_up_on, follow_up_snoozed`);
      }
      if (result.error && missing(result.error)) {
        followUpAvailable = false;
        result = await states(STATUS_COLUMNS);
      }
      if (result.error && missing(result.error)) return null;
      const records: CommercialRecord[] = rows(result).map(row => ({
        quoteId: String(row.quote_id),
        status: isQuoteStatus(row.status) ? row.status : 'draft',
        validUntil: str(row.valid_until),
        statusChangedAt: str(row.status_changed_at),
        statusBy: str(row.status_by),
        rejectReason: isRejectReason(row.reject_reason) ? row.reject_reason : null,
        lastSentRevisionId: str(row.last_sent_revision_id),
        lastSentAt: str(row.last_sent_at),
        archivedAt: str(row.archived_at),
        followUpOn: str(row.follow_up_on),
        followUpSnoozed: !!row.follow_up_snoozed,
        followUpAssignee: str(row.follow_up_assignee),
      }));
      const shown = records.filter(r => r.lastSentRevisionId && (r.status === 'sent' || r.status === 'accepted'));
      const totals = new Map<string, CommercialRecord['totals']>();
      // In chunks: the ids travel in the URL.
      for (let i = 0; i < shown.length; i += 100) {
        const ids = shown.slice(i, i + 100).map(r => r.lastSentRevisionId);
        for (const row of rows(await client.from('quote_revisions').select('id, totals').in('id', ids))) {
          totals.set(String(row.id), row.totals as CommercialRecord['totals']);
        }
      }
      for (const record of shown) record.totals = totals.get(record.lastSentRevisionId!) ?? null;

      const sends = await deliveryRead;
      // Without 0009 there is no `delivery_reason`: simply no delivery warnings.
      const deliveries = sends.error && missing(sends.error) ? [] : rows(sends) as unknown as DeliveryRow[];
      return { records, deliveries, followUpAvailable, followUpAssignable };
    },
  };
}

export const commercialApi = createCommercialApi(dataApi as unknown as CommercialClient);
