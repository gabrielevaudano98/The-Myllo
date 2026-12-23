// Data API adapter for customer links and responses (#57; migration 0008).
// Writes only through the SECURITY DEFINER RPCs myllo_create_share / myllo_revoke_share; reads through
// myllo_quote_client_activity (SECURITY INVOKER: RLS decides). The token hash and the IP HMAC are never
// readable. Errors are thrown with the HTTP status so callers can classify them (domain/syncRetry).
import { dataApi } from '../../integrations/neon/client';
import type { QuoteShare } from '../../../types.ts';

type Row = Record<string, unknown>;
interface Result<T> { data: T | null; error: unknown; status?: number }
export interface SharesClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result<Row>>;
}

/** SQLSTATE of a refused share: revision no longer the last sent, or offer validity already passed. */
export const SHARE_REFUSED_CODE = 'MY409';
const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;
const messageOf = (error: unknown): string => String((error as { message?: unknown } | null)?.message ?? '');
export const isShareSuperseded = (error: unknown) => codeOf(error) === SHARE_REFUSED_CODE && messageOf(error) === 'MYLLO_REVISION_SUPERSEDED';
export const isOfferExpired = (error: unknown) => codeOf(error) === SHARE_REFUSED_CODE && messageOf(error) === 'MYLLO_OFFER_EXPIRED';
/** The server refused this link for good (revision, profile, agreement, private/company): only a new link can work. */
export const shareRefusal = (error: unknown): string | null => codeOf(error) === SHARE_REFUSED_CODE ? messageOf(error) || SHARE_REFUSED_CODE : null;
/** The server does not have 0008 yet: the customer area stays off (UI-SLOTS `linkAvailable: false`). */
export const isSharesUnavailable = (error: unknown) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(String(codeOf(error)));

function failure(result: { error: unknown; status?: number }) {
  const { error, status } = result;
  if (typeof status !== 'number' || status < 100 || status > 599) return error;
  return { ...(error && typeof error === 'object' ? error : { message: String(error) }), status };
}

export interface CreatedShare {
  id: string;
  revisionId: string;
  quoteId: string;
  expiresAt: string;
  /** Only when the server generated the token: shown once, never stored by the server. */
  token?: string;
  replayed: boolean;
}

export type ClientResponseKind = 'accept' | 'reject' | 'question';
export interface ClientResponse {
  id: string;
  shareId: string;
  revisionId: string;
  kind: ClientResponseKind;
  /** Name typed by the customer (acceptance). */
  signerName?: string;
  message?: string;
  rejectReason?: string;
  consentVersion?: string;
  createdAt: string;
}

export interface ClientActivity { shares: QuoteShare[]; responses: ClientResponse[] }

const str = (value: unknown): string | undefined => value == null ? undefined : String(value);
const list = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : [];
const KINDS: readonly string[] = ['accept', 'reject', 'question'];

export function createSharesApi(client: SharesClient) {
  return {
    /**
     * Link for a revision (the last one sent). Pass `shareId` + `tokenHash` to create it from a token
     * generated on the device (idempotent, usable from the outbox); omit both to get a server token once.
     */
    async createShare(input: { revisionId: string; shareId?: string; tokenHash?: string; expiresAt?: string | null }): Promise<CreatedShare> {
      const result = await client.rpc('myllo_create_share', {
        p_revision_id: input.revisionId,
        p_share_id: input.shareId ?? null,
        p_token_hash: input.tokenHash ?? null,
        p_expires_at: input.expiresAt ?? null,
      });
      if (result.error) throw failure(result);
      const row: Row = result.data ?? {};
      return {
        id: String(row.id), revisionId: String(row.revision_id ?? input.revisionId), quoteId: String(row.quote_id ?? ''),
        expiresAt: String(row.expires_at ?? ''), ...(typeof row.token === 'string' ? { token: row.token } : {}), replayed: !!row.replayed,
      };
    },

    /** The link stops working at once; idempotent. */
    async revokeShare(shareId: string): Promise<{ id: string; revokedAt: string }> {
      const result = await client.rpc('myllo_revoke_share', { p_share_id: shareId });
      if (result.error) throw failure(result);
      return { id: String(result.data?.id ?? shareId), revokedAt: String(result.data?.revoked_at ?? '') };
    },

    /** Links (with «Aperto il») and customer responses of a quote, newest first. */
    async listActivity(quoteId: string): Promise<ClientActivity> {
      const result = await client.rpc('myllo_quote_client_activity', { p_quote_id: quoteId });
      if (result.error) throw failure(result);
      const data: Row = result.data ?? {};
      return {
        shares: list(data.shares).map(row => ({
          id: String(row.id), quoteId: String(row.quote_id ?? quoteId), revisionId: String(row.revision_id),
          expiresAt: String(row.expires_at), ...(row.revoked_at ? { revokedAt: String(row.revoked_at) } : {}),
          createdBy: String(row.created_by ?? ''), createdAt: String(row.created_at),
          ...(row.first_opened_at ? { firstViewedAt: String(row.first_opened_at) } : {}),
          ...(row.last_opened_at ? { lastViewedAt: String(row.last_opened_at) } : {}),
          viewCount: Number(row.open_count ?? 0),
        })),
        responses: list(data.responses).filter(row => KINDS.includes(String(row.kind))).map(row => ({
          id: String(row.id), shareId: String(row.share_id), revisionId: String(row.revision_id), kind: row.kind as ClientResponseKind,
          ...(str(row.signer_name) ? { signerName: str(row.signer_name) } : {}),
          ...(str(row.message) ? { message: str(row.message) } : {}),
          ...(str(row.reject_reason) ? { rejectReason: str(row.reject_reason) } : {}),
          ...(str(row.consent_version) ? { consentVersion: str(row.consent_version) } : {}),
          createdAt: String(row.created_at),
        })),
      };
    },
  };
}

export type SharesApi = ReturnType<typeof createSharesApi>;

/** Adapter bound to the Neon Data API. */
export const sharesApi: SharesApi = createSharesApi(dataApi as unknown as SharesClient);
