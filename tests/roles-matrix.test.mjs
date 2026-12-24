// #55 / ADR 0011 §5: what the interface offers to each role. It only hides actions; the database
// matrix is tested in db-migrations-0004. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canInvite, canLeave, inviteAvailability, inviteUrl, memberActions, memberName, ROLE_LABEL, versionAtLeast, visibleRole,
} from '../src/domain/members.ts';

const person = (userId, role, extra = {}) => ({ userId, role, displayName: '', isMe: false, isCreator: false, joinedAt: '', ...extra });
const creator = person('marco', 'owner', { isCreator: true });
const partner = person('pino', 'owner');
const laura = person('laura', 'member');
const invite = { id: 'i1' };
const none = { remove: false, makeOwner: false, makeMember: false };

test('only two roles are shown; the reserved viewer is limited like a Collaboratore', () => {
  assert.deepEqual(Object.values(ROLE_LABEL), ['Titolare', 'Collaboratore']);
  assert.equal(visibleRole('viewer'), 'member');
  assert.equal(visibleRole(null), 'member');
});

test('member actions per role', () => {
  const me = { ...creator, isMe: true };
  const team = [me, partner, laura];
  assert.deepEqual(memberActions('owner', laura, team), { remove: true, makeOwner: true, makeMember: false });
  assert.deepEqual(memberActions('owner', partner, team), { remove: true, makeOwner: false, makeMember: true });
  assert.deepEqual(memberActions('owner', me, team), none, 'never on oneself');
  assert.deepEqual(memberActions('owner', creator, [creator, { ...partner, isMe: true }]), none, 'the creator stays');
  assert.deepEqual(memberActions('owner', partner, [partner, laura]), none, 'the last Titolare stays');
  for (const role of ['member', 'viewer']) for (const target of team) assert.deepEqual(memberActions(role, target, team), none, `${role} on ${target.userId}`);
});

test('who can leave', () => {
  assert.equal(canLeave([creator, { ...laura, isMe: true }]), true);
  assert.equal(canLeave([creator, { ...partner, isMe: true }]), true);
  assert.equal(canLeave([{ ...creator, isMe: true }, partner]), false);
  assert.equal(canLeave([{ ...partner, isMe: true }, laura]), false, 'last Titolare');
  assert.equal(canLeave([{ ...creator, isMe: true }]), false);
});

test('only the Titolare invites, and only with invitations on', () => {
  for (const inviting of ['on', 'off', 'update-required']) for (const myRole of ['owner', 'member', 'viewer']) {
    assert.equal(canInvite(inviting, myRole), inviting === 'on' && myRole === 'owner');
  }
});

test('invitations need the server flag and the minimum client version', () => {
  assert.equal(inviteAvailability(null, '0.0.4'), 'off');
  assert.equal(inviteAvailability({ enabled: false, minClientVersion: null }, '9.0.0'), 'off');
  assert.equal(inviteAvailability({ enabled: true, minClientVersion: null }, '0.0.3'), 'on');
  assert.equal(inviteAvailability({ enabled: true, minClientVersion: '0.0.4' }, '0.0.3'), 'update-required');
  assert.equal(inviteAvailability({ enabled: true, minClientVersion: '0.0.4' }, '0.0.4'), 'on');
  assert.equal(versionAtLeast('0.0.10', '0.0.9'), true);
  assert.equal(versionAtLeast('0.0.3', '0.0.3.1'), false);
  assert.equal(versionAtLeast('dev', '9.0.0'), true);
});

test('names and links', () => {
  assert.equal(memberName({ ...laura, displayName: 'Laura' }), 'Laura');
  assert.equal(memberName({ ...creator, isMe: true }), 'Tu');
  assert.equal(memberName(creator), 'Chi ha creato l’impresa');
  assert.equal(inviteUrl('https://myllo.tyave.com', 'abc'), 'https://myllo.tyave.com/#/invito/abc');
  for (const origin of ['capacitor://localhost', 'https://localhost', 'http://127.0.0.1:4179']) {
    assert.equal(inviteUrl(origin, 'abc'), 'https://myllo.tyave.com/#/invito/abc');
  }
});
