// The impresa adapter (#55, migration 0004) against a recorded fake client, and the storage of the
// invitation token. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { parseHash, formatRoute } from '../src/navigation/routes.ts';
import { safeReturn, withReturn } from '../src/navigation/returnTo.ts';
import { captureInvite, clearInvite, pendingInvite } from '../src/services/inviteToken.ts';

const compiled = await build({
  stdin: { contents: "export * from '../src/services/remote/members.ts';", resolveDir: `${process.cwd()}/tests`, loader: 'ts' },
  bundle: true, write: false, format: 'esm',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'client', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const dataApi = {};' }));
  } }],
});
const { createMembersApi, toMembersError, MEMBERS_ERROR_TEXT } =
  await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

function fake(answers = {}) {
  const calls = [];
  const answer = name => Promise.resolve(answers[name] ?? { data: null, error: null });
  return {
    calls,
    rpc(fn, args) { calls.push({ fn, args }); return answer(fn); },
    from(table) {
      const call = { table, filters: [] };
      calls.push(call);
      const query = {
        select(columns) { call.columns = columns; return query; },
        eq(column, value) { call.filters.push([column, value]); return query; },
        then(resolve, reject) { return answer(table).then(resolve, reject); },
      };
      return query;
    },
  };
}

test('every RPC gets the parameter names of 0004', async () => {
  const client = fake({
    myllo_create_invite: { data: [{ invite_id: 'i1', token: 'tok', expires_at: '2027-01-01T00:00:00Z' }], error: null },
    myllo_accept_invite: { data: 'ws_marco', error: null },
  });
  const api = createMembersApi(client);
  assert.deepEqual(await api.createInvite('ws_marco', '  Laura '), { inviteId: 'i1', token: 'tok', expiresAt: '2027-01-01T00:00:00Z' });
  assert.equal(await api.acceptInvite('tok', ' '), 'ws_marco');
  await api.revokeInvite('i1');
  await api.removeMember('ws_marco', 'laura');
  await api.leaveWorkspace('ws_marco');
  await api.changeRole('ws_marco', 'laura', 'owner');
  await api.renameWorkspace('ws_marco', ' Colori ');
  assert.deepEqual(client.calls.map(c => [c.fn, c.args]), [
    ['myllo_create_invite', { p_workspace_id: 'ws_marco', p_label: 'Laura', p_ttl_hours: 168, p_role: 'member' }],
    ['myllo_accept_invite', { p_token: 'tok', p_display_name: null }],
    ['myllo_revoke_invite', { p_invite_id: 'i1' }],
    ['myllo_remove_member', { p_workspace_id: 'ws_marco', p_user_id: 'laura' }],
    ['myllo_leave_workspace', { p_workspace_id: 'ws_marco' }],
    ['myllo_change_role', { p_workspace_id: 'ws_marco', p_user_id: 'laura', p_role: 'owner' }],
    ['myllo_rename_workspace', { p_workspace_id: 'ws_marco', p_name: 'Colori' }],
  ]);
});

test('members: me first, creator marked, reserved role shown as Collaboratore', async () => {
  const api = createMembersApi(fake({ workspace_members: { error: null, data: [
    { user_id: 'laura', role: 'viewer', display_name: 'Laura', created_at: '2026-02-01' },
    { user_id: 'marco', role: 'owner', display_name: null, created_at: '2026-01-01' },
  ] } }));
  const members = await api.listMembers('ws_marco', 'laura');
  assert.deepEqual(members.map(m => [m.userId, m.role, m.isMe, m.isCreator]), [['laura', 'member', true, false], ['marco', 'owner', false, true]]);
});

test('invitations: only the usable ones, and the token hash is never selected', async () => {
  const client = fake({ workspace_invites: { error: null, data: [
    { id: 'ok', label: 'A', expires_at: '2027-01-02T00:00:00Z', created_at: '1' },
    { id: 'old', expires_at: '2026-01-01T00:00:00Z', created_at: '2' },
    { id: 'gone', expires_at: '2027-01-02T00:00:00Z', revoked_at: '2026-12-01', created_at: '3' },
    { id: 'used', expires_at: '2027-01-02T00:00:00Z', accepted_at: '2026-12-01', created_at: '4' },
  ] } });
  const list = await createMembersApi(client).listInvites('ws_marco', Date.parse('2026-12-22T00:00:00Z'));
  assert.deepEqual(list.map(i => i.id), ['ok']);
  assert.doesNotMatch(client.calls[0].columns, /token|\*/);
});

test('preview maps the five statuses and refuses an empty answer', async () => {
  for (const status of ['valid', 'expired', 'revoked', 'used', 'already_member']) {
    const api = createMembersApi(fake({ myllo_invite_preview: { error: null, data: [{ workspace_id: 'w', workspace_name: 'Colori', label: '', role: 'member', expires_at: 'x', status }] } }));
    assert.equal((await api.previewInvite('tok')).status, status);
  }
  await assert.rejects(createMembersApi(fake({ myllo_invite_preview: { data: [], error: null } })).previewInvite('tok'), { code: 'invite_not_found' });
});

test('the invite flag, and a server without 0004', async () => {
  const on = createMembersApi(fake({ myllo_schema_info: { error: null, data: { flags: { invites: { enabled: true, min_client_version: '0.0.4' } } } } }));
  assert.deepEqual(await on.inviteFlag(), { enabled: true, minClientVersion: '0.0.4' });
  const old = createMembersApi(fake({ myllo_schema_info: { data: null, status: 404, error: { code: 'PGRST202', message: 'no function' } } }));
  assert.equal(await old.inviteFlag(), null);
});

test('every database code has an Italian message; other failures are classified', async () => {
  for (const code of ['invites_disabled', 'role_not_allowed', 'invalid_ttl', 'too_many_invites', 'invite_not_found', 'invite_used', 'invite_revoked',
    'invite_expired', 'already_member', 'member_not_found', 'use_leave', 'workspace_creator', 'last_owner', 'forbidden', 'not_authenticated']) {
    const error = toMembersError({ code: 'P0001', message: `myllo:${code}` }, 400);
    assert.equal(error.code, code);
    assert.equal(error.message, MEMBERS_ERROR_TEXT[code]);
  }
  assert.equal(toMembersError({ code: '42501', message: 'denied' }, 403).code, 'forbidden');
  assert.equal(toMembersError(new TypeError('Failed to fetch')).code, 'offline');
  assert.equal(toMembersError({ message: 'boom' }, 500).code, 'unknown');
  await assert.rejects(createMembersApi({ rpc: () => Promise.reject(new TypeError('Failed to fetch')) }).acceptInvite('t', ''), { code: 'offline' });
});

test('the token leaves the address at once and never reaches the sign-in callback', () => {
  const token = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
  const stored = new Map();
  const replaced = [];
  Object.assign(globalThis, {
    sessionStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: k => stored.delete(k) },
    location: { hash: `#/invito/${token}`, pathname: '/', search: '' },
    history: { state: null, replaceState: (_s, _t, url) => replaced.push(url) },
  });
  captureInvite();
  assert.deepEqual(replaced, ['/#/invito']);
  assert.equal(pendingInvite(), token);
  assert.doesNotMatch(withReturn('https://myllo.tyave.com/?auth=callback', `#/invito/${token}`), new RegExp(token));
  assert.equal(safeReturn(`/invito/${token}`), '#/invito');
  assert.equal(formatRoute(parseHash('#/invito')), '#/invito');
  globalThis.location.hash = '#/invito/troncato';
  captureInvite();
  assert.equal(pendingInvite(), null, 'a broken link does not show an older invitation');
  clearInvite();
});
