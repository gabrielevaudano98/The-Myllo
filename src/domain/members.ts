// Pure decisions for «Collaboratori» and invitations (#55, ADR 0011 §5). They only hide actions:
// the server (RLS and the 0004 RPCs) is the authority.
import type { WorkspaceRole } from '../../types.ts';

export type MemberRole = 'owner' | 'member';

export interface MemberView {
  userId: string;
  /** Empty when the person gave no name (the account that created the impresa). */
  displayName: string;
  role: MemberRole;
  isMe: boolean;
  /** The account the impresa was created for: it cannot be removed, demoted or leave. */
  isCreator: boolean;
  joinedAt: string;
}

export interface InviteView { id: string; label: string; expiresAt: string; createdAt: string }

export const ROLE_LABEL: Record<MemberRole, string> = { owner: 'Titolare', member: 'Collaboratore' };

/** `viewer` is reserved and never offered: shown, and limited, like a Collaboratore. */
export const visibleRole = (role: WorkspaceRole | string | null | undefined): MemberRole => role === 'owner' ? 'owner' : 'member';

export const memberName = (member: Pick<MemberView, 'displayName' | 'isMe' | 'role'>) =>
  member.displayName || (member.isMe ? 'Tu' : `${ROLE_LABEL[member.role]} senza nome`);

export interface MemberActions { remove: boolean; makeOwner: boolean; makeMember: boolean }

export function memberActions(myRole: WorkspaceRole, member: Pick<MemberView, 'role' | 'isMe' | 'isCreator'>, members: readonly Pick<MemberView, 'role'>[]): MemberActions {
  const none = { remove: false, makeOwner: false, makeMember: false };
  // Own membership is changed with «Esci dall'impresa», never from the list.
  if (myRole !== 'owner' || member.isMe || member.isCreator) return none;
  const lastOwner = member.role === 'owner' && members.filter(m => m.role === 'owner').length <= 1;
  return { remove: !lastOwner, makeOwner: member.role !== 'owner', makeMember: member.role === 'owner' && !lastOwner };
}

export function canLeave(members: readonly Pick<MemberView, 'role' | 'isMe' | 'isCreator'>[]): boolean {
  const me = members.find(m => m.isMe);
  if (!me || me.isCreator || members.length < 2) return false;
  return me.role !== 'owner' || members.filter(m => m.role === 'owner').length > 1;
}

export type SectionMode =
  /** Nothing is rendered. */
  | 'hidden'
  /** One discreet entry: «Invita un collaboratore». */
  | 'entry'
  | 'list';

/** `available`: invitations are switched on for this build. */
export function sectionMode(input: { available: boolean; myRole: WorkspaceRole; members: readonly unknown[] | null; invites: readonly unknown[] }): SectionMode {
  const { available, myRole, members, invites } = input;
  if (!members) return 'hidden';
  if (members.length >= 2) return 'list';
  if (!available || myRole !== 'owner') return 'hidden';
  return invites.length ? 'list' : 'entry';
}

export const canInvite = (available: boolean, myRole: WorkspaceRole) => available && myRole === 'owner';

export interface InviteFlag { enabled: boolean; minClientVersion: string | null }

/** Numeric, segment by segment («0.0.10» > «0.0.9», «0.0.3.1» > «0.0.3»). A dev build is always recent. */
export function versionAtLeast(version: string, minimum: string | null | undefined): boolean {
  if (!minimum || version === 'dev') return true;
  const parts = (value: string) => value.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const a = parts(version), b = parts(minimum);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

export type InviteAvailability = 'on' | 'off' | 'update-required';
export function inviteAvailability(flag: InviteFlag | null, version: string): InviteAvailability {
  if (!flag?.enabled) return 'off';
  return versionAtLeast(version, flag.minClientVersion) ? 'on' : 'update-required';
}

/** Link sent to the invited person. The native app has no web origin of its own. */
export function inviteUrl(origin: string, token: string): string {
  const web = /^https:\/\//.test(origin) && !/^https:\/\/localhost(:|$)/.test(origin);
  return `${web ? origin.replace(/\/+$/, '') : 'https://myllo.tyave.com'}/#/invito/${encodeURIComponent(token)}`;
}

export function inviteMessage(companyName: string, url: string): string {
  const company = companyName.replace(/\s+/g, ' ').trim();
  return `Ti invito a lavorare con me${company ? ` in «${company}»` : ''} su Myllo.\nApri il link, accedi e accetta: ${url}\nVale 7 giorni e si usa una volta sola.`;
}
