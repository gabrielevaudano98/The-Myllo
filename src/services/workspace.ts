// Current workspace (impresa), membership list and detection of migration 0004
// (#55, ADR 0011). Like migration 0003 (db.getServerFeatures), this code may be
// deployed before the migration: while the server has no `workspace_members`
// table everything keeps filtering by `user_id`, exactly as before.
//
// Assumed 0004 names: table `workspace_members(workspace_id, user_id, role)`
// where an account can read its own rows; column `workspace_id` on `clients`,
// `quotes`, `company_settings`, `quote_deliveries`; personal workspace id
// `ws_<user_id>`, filled by a database trigger when an insert omits it.

import { dataApi, neonAuth } from '../integrations/neon/client';
import {
  activeWorkspaceId, personalWorkspaceId, readWorkspaces, selectWorkspace, writeWorkspaces,
  type Membership,
} from './workspaceScope';

export * from './workspaceScope';

export type RowScope = readonly ['user_id' | 'workspace_id', string];

/** A "no workspaces" answer is asked again after this delay, so the migration is picked up without a reload. */
export const WORKSPACE_RECHECK_MS = 5 * 60_000;

const unfiltered = new Map<string, number>();
const probes = new Map<string, Promise<WorkspaceRefresh>>();

export interface WorkspaceRefresh {
  /** False: the server has no workspaces (before 0004), or did not answer with a list. */
  available: boolean;
  memberships: Membership[];
}

const UNAVAILABLE: WorkspaceRefresh = Object.freeze({ available: false, memberships: [] });

/** PostgREST/Postgres answers for a table or column this schema does not have. */
function isMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '42P01' || code === '42703' || code === 'PGRST205';
}

/** The browser session still belongs to this account: a list read under another one proves nothing. */
async function sameAccount(userId: string): Promise<boolean> {
  try {
    const result = await neonAuth.getSession({ fetchOptions: { cache: 'no-store', headers: { 'X-Force-Fetch': 'true' } } });
    return result.data?.user?.id === userId;
  } catch { return false; }
}

async function probe(userId: string): Promise<WorkspaceRefresh> {
  let request: PromiseLike<{ data?: unknown; error?: unknown; status?: number }>;
  // A Data API client without these builder methods (older adapter, narrow test double).
  try { request = dataApi.from('workspace_members').select('workspace_id, role').eq('user_id', userId) as never; }
  catch { return UNAVAILABLE; }
  let result: Awaited<typeof request>;
  try { result = await request; }
  catch (error) {
    if (error instanceof TypeError && /is not a function/.test(error.message)) return UNAVAILABLE;
    throw error;
  }
  if (result?.error) {
    if (!isMissing(result.error)) {
      const error = result.error;
      throw typeof result.status === 'number' && result.status >= 100 ? { ...(typeof error === 'object' ? error : { message: String(error) }), status: result.status } : error;
    }
    unfiltered.set(userId, Date.now());
    // Never "lost": a missing table says nothing about memberships.
    const stored = readWorkspaces(userId);
    if (stored.memberships.length) writeWorkspaces(userId, { ...stored, memberships: [] });
    return UNAVAILABLE;
  }
  if (!Array.isArray(result?.data)) return UNAVAILABLE;
  const memberships: Membership[] = result.data
    .filter((row: any) => typeof row?.workspace_id === 'string')
    .map((row: any) => ({ workspaceId: row.workspace_id, role: row.role === 'owner' || row.role === 'member' ? row.role : 'viewer' }));
  const current = new Set(memberships.map(m => m.workspaceId));
  const personal = personalWorkspaceId(userId);
  // The personal workspace cannot be lost (its owner cannot be removed) and may
  // not exist yet for an account without data.
  const gone = () => readWorkspaces(userId).memberships.map(m => m.workspaceId).filter(id => id !== personal && !current.has(id));
  if (gone().length && !(await sameAccount(userId))) return UNAVAILABLE;
  const stored = readWorkspaces(userId);
  const lost = new Set([...stored.lost, ...gone()]);
  for (const id of current) lost.delete(id); // invited again before the cleanup ran
  if (!memberships.length) unfiltered.set(userId, Date.now());
  else unfiltered.delete(userId);
  const next = { ...stored, memberships, lost: [...lost] };
  if (JSON.stringify(next) !== JSON.stringify(stored)) writeWorkspaces(userId, next);
  return { available: true, memberships };
}

/** Read the membership list from the server (one request shared by concurrent callers). */
export function refreshWorkspaces(userId: string): Promise<WorkspaceRefresh> {
  let pending = probes.get(userId);
  if (!pending) {
    pending = probe(userId).finally(() => { probes.delete(userId); });
    probes.set(userId, pending);
  }
  return pending;
}

/**
 * The column and value that select the active workspace's rows. The workspace is
 * captured synchronously on call, so a switch while a request is being prepared
 * cannot redirect it.
 *
 * The personal workspace filters by `user_id` until the server is known to have
 * a membership for this account (before 0004, or an account with no data yet).
 */
export async function rowScope(userId: string): Promise<RowScope> {
  const workspaceId = activeWorkspaceId(userId);
  if (workspaceId !== personalWorkspaceId(userId) || readWorkspaces(userId).memberships.length) return ['workspace_id', workspaceId];
  const checked = unfiltered.get(userId);
  if (checked === undefined || Date.now() - checked >= WORKSPACE_RECHECK_MS) {
    if ((await refreshWorkspaces(userId)).memberships.length) return ['workspace_id', workspaceId];
  }
  return ['user_id', userId];
}

/** `workspace_id` to send with an insert: omitted for the personal workspace (the database fills it). */
export function insertWorkspace(userId: string, scope: RowScope): { workspace_id?: string } {
  return scope[0] === 'workspace_id' && scope[1] !== personalWorkspaceId(userId) ? { workspace_id: scope[1] } : {};
}

/** Forget a lost workspace once its local data has been removed, and go back to the personal one. */
export function forgetWorkspace(userId: string, workspaceId: string): void {
  if (activeWorkspaceId(userId) === workspaceId) selectWorkspace(userId, personalWorkspaceId(userId));
  const stored = readWorkspaces(userId);
  writeWorkspaces(userId, { ...stored, lost: stored.lost.filter(id => id !== workspaceId) });
}

/** For tests: forget cached server answers. */
export function resetWorkspaceCache(): void { unfiltered.clear(); probes.clear(); }
