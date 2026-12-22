// Data API adapter for the impresa: members and invitations (#55, ADR 0011; migration 0004).
// Writes only through the SECURITY DEFINER RPCs. The invite token travels only in a request body:
// nothing here logs it, and errors never carry it.
import { dataApi } from '../../integrations/neon/client';
import { visibleRole, type InviteFlag, type InviteView, type MemberRole, type MemberView } from '../../domain/members';

type Row = Record<string, unknown>;
interface Result { data: unknown; error: unknown; status?: number }
interface Query extends PromiseLike<Result> { eq(column: string, value: unknown): Query }
export interface MembersClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result>;
  from(table: string): { select(columns: string): Query };
}

export type MembersErrorCode =
  | 'invites_disabled' | 'role_not_allowed' | 'invalid_ttl' | 'too_many_invites' | 'invite_not_found'
  | 'invite_used' | 'invite_revoked' | 'invite_expired' | 'already_member' | 'member_not_found' | 'use_leave'
  | 'workspace_creator' | 'last_owner' | 'forbidden' | 'not_authenticated' | 'unavailable' | 'offline' | 'unknown';

export const MEMBERS_ERROR_TEXT: Record<MembersErrorCode, string> = {
  invites_disabled: 'Gli inviti non sono ancora attivi.',
  role_not_allowed: 'Questo ruolo non si può assegnare.',
  invalid_ttl: 'La durata dell’invito deve essere di 7 giorni al massimo.',
  too_many_invites: 'Ci sono già 20 inviti in attesa. Revocane uno e riprova.',
  invite_not_found: 'Questo link non è valido o non è completo.',
  invite_used: 'Questo invito è già stato usato.',
  invite_revoked: 'Questo invito è stato revocato.',
  invite_expired: 'Questo invito è scaduto.',
  already_member: 'Fai già parte di questa impresa.',
  member_not_found: 'Questa persona non fa più parte dell’impresa.',
  use_leave: 'Per uscire usa «Esci dall’impresa».',
  workspace_creator: 'Chi ha creato l’impresa non può essere tolto.',
  last_owner: 'Serve almeno un Titolare.',
  forbidden: 'Non hai il permesso di fare questa operazione.',
  not_authenticated: 'La sessione è scaduta. Accedi di nuovo.',
  unavailable: 'Questa funzione non è ancora disponibile.',
  offline: 'Serve la connessione. Controlla la rete e riprova.',
  unknown: 'Operazione non riuscita. Riprova tra poco.',
};

export class MembersError extends Error {
  readonly code: MembersErrorCode;
  readonly status?: number;
  constructor(code: MembersErrorCode, status?: number) {
    super(MEMBERS_ERROR_TEXT[code]);
    this.name = 'MembersError';
    this.code = code;
    this.status = status;
  }
}

export function toMembersError(error: unknown, status?: number): MembersError {
  if (error instanceof MembersError) return error;
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  const known = /^myllo:([a-z_]+)/.exec(String(message ?? ''))?.[1];
  if (known && known in MEMBERS_ERROR_TEXT) return new MembersError(known as MembersErrorCode, status);
  if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(String(code))) return new MembersError('unavailable', status);
  if (code === '42501') return new MembersError('forbidden', status);
  if (status === 401) return new MembersError('not_authenticated', status);
  if (status === 0 || error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(String(message ?? ''))) return new MembersError('offline', status);
  return new MembersError('unknown', status);
}

export const membersErrorText = (error: unknown) => toMembersError(error).message;

export type InviteStatus = 'valid' | 'expired' | 'revoked' | 'used' | 'already_member';
export interface InvitePreview { workspaceId: string; workspaceName: string; label: string; role: MemberRole; expiresAt: string; status: InviteStatus }
export interface WorkspaceSummary { workspaceId: string; name: string; role: MemberRole; autoCreated: boolean; memberCount: number }

const STATUSES: readonly string[] = ['valid', 'expired', 'revoked', 'used', 'already_member'];
const rows = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : value && typeof value === 'object' ? [value as Row] : [];
const text = (value: unknown) => value == null ? '' : String(value);

export function createMembersApi(client: MembersClient) {
  async function send(request: () => PromiseLike<Result>): Promise<unknown> {
    let result: Result;
    try { result = await request(); }
    catch (error) { throw toMembersError(error); }
    if (result.error) throw toMembersError(result.error, result.status);
    return result.data;
  }
  const call = (fn: string, args: Record<string, unknown> = {}) => send(() => client.rpc(fn, args));

  return {
    /** Null: the server has no 0004, so there is nothing to show. */
    async inviteFlag(): Promise<InviteFlag | null> {
      try {
        const info = await call('myllo_schema_info') as { flags?: { invites?: { enabled?: unknown; min_client_version?: unknown } } } | null;
        const flag = info?.flags?.invites;
        return flag ? { enabled: flag.enabled === true, minClientVersion: flag.min_client_version ? String(flag.min_client_version) : null } : null;
      } catch (error) {
        if ((error as MembersError).code === 'unavailable') return null;
        throw error;
      }
    },

    async ensureWorkspace(): Promise<string> {
      try {
        return text(await call('myllo_ensure_workspace'));
      } catch {
        // On Neon the first call of a brand-new account can be refused once while the token settles
        // (seen on a test branch, 22 Dec 2026): one retry after a short pause.
        await new Promise(resolve => setTimeout(resolve, 600));
        return text(await call('myllo_ensure_workspace'));
      }
    },

    async listWorkspaces(): Promise<WorkspaceSummary[]> {
      return rows(await call('myllo_list_my_workspaces')).map(row => ({
        workspaceId: text(row.workspace_id), name: text(row.name), role: visibleRole(text(row.role)),
        autoCreated: row.auto_created === true, memberCount: Number(row.member_count ?? 1),
      }));
    },

    async listMembers(workspaceId: string, userId: string): Promise<MemberView[]> {
      const data = await send(() => client.from('workspace_members').select('workspace_id, user_id, role, display_name, created_at').eq('workspace_id', workspaceId));
      return rows(data).map(row => ({
        userId: text(row.user_id), displayName: text(row.display_name), role: visibleRole(text(row.role)),
        isMe: row.user_id === userId, isCreator: workspaceId === `ws_${text(row.user_id)}`, joinedAt: text(row.created_at),
      })).sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.joinedAt.localeCompare(b.joinedAt));
    },

    /** Invitations still usable (Titolare only: RLS returns nothing to others). */
    async listInvites(workspaceId: string, now = Date.now()): Promise<InviteView[]> {
      const data = await send(() => client.from('workspace_invites').select('id, label, expires_at, created_at, revoked_at, accepted_at').eq('workspace_id', workspaceId));
      return rows(data)
        .filter(row => !row.revoked_at && !row.accepted_at && Date.parse(text(row.expires_at)) > now)
        .map(row => ({ id: text(row.id), label: text(row.label), expiresAt: text(row.expires_at), createdAt: text(row.created_at) }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    /** The token is returned once and never stored by the server. */
    async createInvite(workspaceId: string, label: string, ttlHours = 168): Promise<{ inviteId: string; token: string; expiresAt: string }> {
      const [row] = rows(await call('myllo_create_invite', { p_workspace_id: workspaceId, p_label: label.trim(), p_ttl_hours: ttlHours, p_role: 'member' }));
      if (!row?.token) throw new MembersError('unknown');
      return { inviteId: text(row.invite_id), token: text(row.token), expiresAt: text(row.expires_at) };
    },

    async previewInvite(token: string): Promise<InvitePreview> {
      const [row] = rows(await call('myllo_invite_preview', { p_token: token }));
      if (!row || !STATUSES.includes(text(row.status))) throw new MembersError('invite_not_found');
      return {
        workspaceId: text(row.workspace_id), workspaceName: text(row.workspace_name), label: text(row.label),
        role: visibleRole(text(row.role)), expiresAt: text(row.expires_at), status: row.status as InviteStatus,
      };
    },

    /** Returns the id of the impresa joined. */
    async acceptInvite(token: string, displayName: string): Promise<string> {
      return text(await call('myllo_accept_invite', { p_token: token, p_display_name: displayName.trim() || null }));
    },

    async revokeInvite(inviteId: string): Promise<boolean> {
      return await call('myllo_revoke_invite', { p_invite_id: inviteId }) === true;
    },
    async removeMember(workspaceId: string, userId: string): Promise<void> {
      await call('myllo_remove_member', { p_workspace_id: workspaceId, p_user_id: userId });
    },
    async leaveWorkspace(workspaceId: string): Promise<void> {
      await call('myllo_leave_workspace', { p_workspace_id: workspaceId });
    },
    async changeRole(workspaceId: string, userId: string, role: MemberRole): Promise<void> {
      await call('myllo_change_role', { p_workspace_id: workspaceId, p_user_id: userId, p_role: role });
    },
    async renameWorkspace(workspaceId: string, name: string): Promise<void> {
      await call('myllo_rename_workspace', { p_workspace_id: workspaceId, p_name: name.trim() });
    },
  };
}

export type MembersApi = ReturnType<typeof createMembersApi>;

/** Adapter bound to the Neon Data API. */
export const membersApi: MembersApi = createMembersApi(dataApi as unknown as MembersClient);
