// Removal of the local data of a workspace the account no longer belongs to
// (#55, ADR 0011 §7): count what would be lost, warn, then delete that scope's
// IndexedDB database. The personal workspace is never touched.

import { countScopeWork, deleteScopeDatabase } from './offline';
import { discardRoomDraft, idbDraftStorage } from './roomDrafts';
import { forgetWorkspace } from './workspace';
import { personalWorkspaceId, workspaceScope } from './workspaceScope';

/** Local changes of that workspace which never reached the server. */
export async function pendingLostChanges(userId: string, workspaceId: string): Promise<number> {
  return (await countScopeWork(workspaceScope(userId, workspaceId))).pending;
}

export async function removeLostWorkspace(userId: string, workspaceId: string): Promise<void> {
  if (workspaceId === personalWorkspaceId(userId)) throw new Error('WORKSPACE_PERSONAL_PROTECTED');
  const scope = workspaceScope(userId, workspaceId);
  const { quotes } = await countScopeWork(scope);
  // Unfinished room measurements live in their own database, keyed by quote.
  for (const quote of quotes) {
    for (const roomId of [null, ...quote.roomIds]) await discardRoomDraft(idbDraftStorage, userId, quote.id, roomId).catch(() => {});
  }
  await deleteScopeDatabase(scope);
  forgetWorkspace(userId, workspaceId);
}
