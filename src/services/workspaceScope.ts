// Which workspace (impresa) this tab is working in, and the local storage scope
// that follows from it (#55, ADR 0011 §8). No network and no IndexedDB here:
// offline.ts needs the scope synchronously and must not depend on the Data API.
//
// Only ids and roles are remembered (never document data), so an offline start
// opens the same scope as the last online one.

import type { WorkspaceRole } from '../../types';
import { getPreference, setPreference } from './preferences';

export interface Membership { workspaceId: string; role: WorkspaceRole }

export interface StoredWorkspaces {
  /** Default workspace for the next load. */
  active?: string;
  memberships: Membership[];
  /** Workspaces the account no longer belongs to, whose local data is still to be removed. */
  lost: string[];
}

/** The workspace created automatically for an account (ADR 0011 §3: deterministic id). */
export const personalWorkspaceId = (userId: string) => `ws_${userId}`;

/**
 * IndexedDB (and lock/channel) scope. The personal workspace keeps today's
 * database name, so no local migration; any other one gets `userId~workspaceId`.
 */
export function workspaceScope(userId: string, workspaceId: string): string {
  // `~` is the separator and encodeURIComponent leaves it as is: it is escaped in every part, the
  // personal scope included (SECURITY-REVIEW-004 S-09: account «a~b» would otherwise open the database
  // of account «a» in company «b»). Account ids are UUIDs, so today's names do not change.
  const part = (value: string) => encodeURIComponent(value).split('~').join('%7E');
  if (workspaceId === personalWorkspaceId(userId)) return part(userId);
  return `${part(userId)}~${part(workspaceId)}`;
}

const storageKey = (userId: string) => `myllo:workspaces:${userId}`;
const ROLES: readonly string[] = ['owner', 'member', 'viewer'];
const validMembership = (value: unknown): value is Membership => {
  const row = value as Partial<Membership> | null;
  return typeof row?.workspaceId === 'string' && !!row.workspaceId && ROLES.includes(String(row.role));
};

export function readWorkspaces(userId: string): StoredWorkspaces {
  try {
    const value = JSON.parse(getPreference(storageKey(userId)) ?? 'null');
    return {
      ...(typeof value?.active === 'string' && value.active ? { active: value.active } : {}),
      memberships: Array.isArray(value?.memberships) ? value.memberships.filter(validMembership) : [],
      lost: Array.isArray(value?.lost) ? value.lost.filter((id: unknown) => typeof id === 'string' && id) : [],
    };
  } catch { return { memberships: [], lost: [] }; }
}

// The selection is per tab: another tab switching workspace must not move the
// scope under a mounted screen.
const selected = new Map<string, string>();
const listeners = new Set<() => void>();

export function subscribeWorkspaces(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function writeWorkspaces(userId: string, value: StoredWorkspaces): void {
  setPreference(storageKey(userId), JSON.stringify(value));
  listeners.forEach(listener => listener());
}

export function activeWorkspaceId(userId: string): string {
  let id = selected.get(userId);
  if (id === undefined) {
    const stored = readWorkspaces(userId);
    const known = stored.active !== undefined &&
      (stored.memberships.some(m => m.workspaceId === stored.active) || stored.lost.includes(stored.active));
    id = known ? stored.active! : personalWorkspaceId(userId);
    selected.set(userId, id);
  }
  return id;
}

/** Scope of the workspace this tab is working in. */
export const userScope = (userId: string) => workspaceScope(userId, activeWorkspaceId(userId));

/** Switch this tab (and the next load). Only the personal workspace or a current membership. */
export function selectWorkspace(userId: string, workspaceId: string): boolean {
  const stored = readWorkspaces(userId);
  if (workspaceId !== personalWorkspaceId(userId) && !stored.memberships.some(m => m.workspaceId === workspaceId)) return false;
  selected.set(userId, workspaceId);
  writeWorkspaces(userId, { ...stored, active: workspaceId });
  return true;
}

/** Role in the active workspace. The server is the authority: this only hides actions. */
export function activeRole(userId: string): WorkspaceRole {
  const id = activeWorkspaceId(userId);
  if (id === personalWorkspaceId(userId)) return 'owner';
  return readWorkspaces(userId).memberships.find(m => m.workspaceId === id)?.role ?? 'viewer';
}

/** For tests: drop the per-tab selection, as a reload would. */
export function resetWorkspaceSelection(): void { selected.clear(); }
