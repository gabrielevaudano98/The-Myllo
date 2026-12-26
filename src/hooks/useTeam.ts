// The people of the impresa a task can be given to. Empty while there is nobody else: then nothing about people is shown.
import { useContext, useEffect, useState } from 'react';
import { SessionContext } from '../contexts/SessionContext';
import { memberName } from '../domain/members';
import { membersApi } from '../services/remote/members';
import { logger } from '../services/logger';

export interface TeamMember { userId: string; name: string; isMe: boolean }

export function useTeam(enabled = true): readonly TeamMember[] {
  const session = useContext(SessionContext);
  const userId = session?.userId ?? null;
  const workspaceId = session?.workspaceId ?? null;
  const [team, setTeam] = useState<readonly TeamMember[]>([]);
  useEffect(() => {
    if (!enabled || !userId || !workspaceId) return;
    let active = true;
    const load = () => membersApi.listMembers(workspaceId, userId).then(members => {
      if (active) setTeam(members.length > 1 ? members.map(member => ({ userId: member.userId, name: memberName(member), isMe: member.isMe })) : []);
    }).catch(error => { logger.warn('team.load_failed', { error: (error as Error)?.name }); });
    void load();
    window.addEventListener('online', load);
    return () => { active = false; window.removeEventListener('online', load); };
  }, [enabled, userId, workspaceId]);
  return team;
}
