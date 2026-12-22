import { useSyncExternalStore } from 'react';
import type { WorkspaceRole } from '../../types';
import { useSession } from '../contexts/SessionContext';
import { activeRole, personalWorkspaceId, subscribeWorkspaces } from '../services/workspace';

/**
 * Role in the active workspace (#55), only to hide actions: the server decides.
 * `shared` is true when working in someone else's impresa.
 */
export function useRole() {
  const { userId, workspaceId } = useSession();
  const role: WorkspaceRole | null = useSyncExternalStore(subscribeWorkspaces, () => userId ? activeRole(userId) : null);
  return {
    role,
    workspaceId,
    isOwner: role === 'owner',
    canWrite: role === 'owner' || role === 'member',
    shared: !!userId && workspaceId !== personalWorkspaceId(userId),
  };
}
