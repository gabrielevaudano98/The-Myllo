// Data for the «Collaboratori» section and «Cambia impresa» (#55). The components stay
// presentational; the page that mounts them calls these hooks.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSession } from '../contexts/SessionContext';
import { inviteAvailability, inviteMessage, inviteUrl, visibleRole, type InviteAvailability, type InviteView, type MemberRole, type MembersStatus, type MemberView } from '../domain/members';
import { afterDialogsUnwound } from '../navigation/dialogHistory';
import { membersApi, membersErrorText, toMembersError, type MembersApi, type WorkspaceSummary } from '../services/remote/members';
import { copyText, mailtoUrl, whatsappUrl } from '../services/shareLinks';
import { activeRole, personalWorkspaceId, readWorkspaces, refreshWorkspaces, selectWorkspace, subscribeWorkspaces } from '../services/workspace';
import { pendingLostChanges } from '../services/workspaceCleanup';
import { logger } from '../services/logger';
import { APP_VERSION } from '../utils/appVersion';
import type { ShareChannel } from '../components/CollaboratorsSection';
import type { WorkspaceOption } from '../components/WorkspaceMenu';

/** Opens another impresa on Home: the screen being left belongs to the previous one. */
export function openWorkspace(userId: string, workspaceId: string): void {
  afterDialogsUnwound(() => {
    history.replaceState(null, '', `${location.pathname}${location.search}#/`);
    selectWorkspace(userId, workspaceId);
  });
}

/** The membership list after a change: a read already in flight may predate it. */
export async function refreshUntil(userId: string, ready: (ids: string[]) => boolean): Promise<void> {
  const ids = async () => (await refreshWorkspaces(userId)).memberships.map(m => m.workspaceId);
  if (!ready(await ids())) await ids();
}

interface Loaded { status: MembersStatus; inviting: InviteAvailability; members: MemberView[] | null; invites: InviteView[] }
const NOTHING: Loaded = { status: 'loading', inviting: 'off', members: null, invites: [] };

export function useCollaborators(companyName: string, api: MembersApi = membersApi) {
  const { userId, workspaceId } = useSession();
  const [data, setData] = useState<Loaded>(NOTHING);
  const role = useSyncExternalStore(subscribeWorkspaces, () => userId ? activeRole(userId) : 'viewer');

  const load = useCallback(async () => {
    if (!userId) return;
    if (!workspaceId) { setData({ ...NOTHING, status: 'unavailable' }); return; }
    try {
      const flag = await api.inviteFlag();
      if (!flag) { setData({ ...NOTHING, status: 'unavailable' }); return; }
      const personal = workspaceId === personalWorkspaceId(userId);
      let members = await api.listMembers(workspaceId, userId);
      const inviting = inviteAvailability(flag, APP_VERSION);
      // A new account has no impresa on the server until its first save.
      if (!members.length && personal && inviting === 'on') {
        await api.ensureWorkspace();
        members = await api.listMembers(workspaceId, userId);
      }
      const owner = members.find(m => m.isMe)?.role === 'owner';
      setData({ status: 'ready', inviting, members, invites: owner ? await api.listInvites(workspaceId) : [] });
    } catch (error) {
      // Offline or refused: what was already read stays on screen.
      setData(previous => previous.members ? previous : { ...previous, status: 'failed' });
      logger.warn('members.load_failed', { error });
    }
  }, [api, userId, workspaceId]);

  useEffect(() => {
    setData(NOTHING);
    void load();
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [load]);

  /** Runs a change, then reads the list again. Throws the Italian message. */
  const change = async (action: () => Promise<unknown>) => {
    try { await action(); }
    catch (error) { throw toMembersError(error); }
    finally { await load(); }
  };

  const myRole: MemberRole = data.members?.find(m => m.isMe)?.role ?? visibleRole(role);
  return {
    ...data,
    myRole,
    companyName,
    onRetry: () => { setData(NOTHING); return load(); },
    onCreateInvite: async (label: string) => {
      try {
        const invite = await api.createInvite(workspaceId!, label);
        void load();
        return { url: inviteUrl(location.origin, invite.token) };
      } catch (error) { return { error: membersErrorText(error) }; }
    },
    onShareInvite: async (url: string, channel: ShareChannel) => {
      const message = inviteMessage(companyName, url);
      if (channel === 'copy') return copyText(url);
      if (channel === 'whatsapp') window.open(whatsappUrl(null, message), '_blank', 'noopener,noreferrer');
      else location.href = mailtoUrl(null, { url, companyName }).replace(/\?.*$/, `?subject=${encodeURIComponent('Invito su Myllo')}&body=${encodeURIComponent(message)}`);
      return true;
    },
    onRevokeInvite: (id: string) => change(() => api.revokeInvite(id)),
    onRemoveMember: (member: string) => change(() => api.removeMember(workspaceId!, member)),
    onChangeRole: (member: string, next: MemberRole) => change(() => api.changeRole(workspaceId!, member, next)),
    onLeave: async () => {
      try {
        await api.leaveWorkspace(workspaceId!);
        // The lost membership then shows the warning that removes this impresa's local data.
        await refreshUntil(userId!, ids => !ids.includes(workspaceId!));
      } catch (error) { throw toMembersError(error); }
    },
  };
}

/** Props of `WorkspaceMenu`. No request is made for an account with a single impresa. */
export function useWorkspaceList(api: MembersApi = membersApi): { workspaces: WorkspaceOption[]; onSwitch: (id: string) => void } {
  const { userId, workspaceId } = useSession();
  const ids = useSyncExternalStore(subscribeWorkspaces, () => userId ? readWorkspaces(userId).memberships.map(m => m.workspaceId).join('\n') : '');
  const [names, setNames] = useState<WorkspaceSummary[]>([]);
  const [pending, setPending] = useState(0);
  const several = ids.includes('\n');

  useEffect(() => {
    if (!userId || !workspaceId || !several) return;
    let current = true;
    const count = () => void pendingLostChanges(userId, workspaceId).then(n => { if (current) setPending(n); }, () => {});
    count();
    void api.listWorkspaces().then(list => { if (current) setNames(list); }, error => logger.warn('members.workspaces_failed', { error }));
    const timer = setInterval(count, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [api, userId, workspaceId, several, ids]);

  const workspaces = useMemo(() => !userId || !several ? [] : ids.split('\n').map(id => ({
    id,
    name: names.find(w => w.workspaceId === id)?.name || (id === personalWorkspaceId(userId) ? 'La tua impresa' : 'Impresa condivisa'),
    active: id === workspaceId,
    pendingChanges: id === workspaceId ? pending : 0,
  })), [userId, workspaceId, several, ids, names, pending]);

  return { workspaces, onSwitch: (id: string) => { if (userId) openWorkspace(userId, id); } };
}
