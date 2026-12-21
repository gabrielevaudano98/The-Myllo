// #55 / ADR 0011: workspaces on the client. Two workspaces in one browser never
// share a cache, a lost membership is cleaned only after the warning, and a
// server without migration 0004 behaves exactly as before. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { createFakeDataApi } from './helpers/fakeDataApi.mjs';

Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

// One bundle, so every module shares the selected workspace as in the app.
const compiled = await build({
  stdin: {
    contents: [
      "export * as offline from '../src/services/offline.ts';",
      "export * as workspace from '../src/services/workspace.ts';",
      "export * as cleanup from '../src/services/workspaceCleanup.ts';",
      "export * as drafts from '../src/services/roomDrafts.ts';",
      "export * as db from '../src/services/db.ts';",
      "export * as archive from '../src/services/archiveSnapshot.ts';",
      "export * from '../src/hooks/useRole.ts';",
    ].join('\n'),
    resolveDir: `${process.cwd()}/tests`, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stubs',
    setup(b) {
      const stub = (filter, contents) => {
        const namespace = `stub-${filter.source}`;
        b.onResolve({ filter }, () => ({ path: 'stub', namespace }));
        b.onLoad({ filter: /.*/, namespace }, () => ({ contents, loader: 'js' }));
      };
      stub(/integrations\/neon\/client$/, `export const dataApi = { from: (...a) => globalThis.__fake.from(...a) };
        export const neonAuth = { getSession: async () => ({ data: globalThis.__signedIn ? { user: { id: globalThis.__signedIn } } : null }) };`);
      stub(/^react$/, 'export const useSyncExternalStore = (_subscribe, read) => read();');
      stub(/contexts\/SessionContext$/, 'export const useSession = () => globalThis.__session;');
    },
  }],
});
const { offline, workspace, cleanup, drafts, db, archive, useRole } =
  await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const use = (seed, options) => {
  const fake = createFakeDataApi(seed, options);
  globalThis.__fake = fake;
  workspace.resetWorkspaceCache();
  db.resetServerFeatures();
  return fake;
};
const databaseNames = async () => (await indexedDB.databases()).map(d => d.name);
const info = (id, extra = {}) => ({ id, name: `Cliente ${id}`, address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '', pdfLanguage: 'it', createdAt: '2026-01-01T00:00:00.000Z', ...extra });
const quote = (id) => ({ id, date: '01/01/2026', type: 'interni', rooms: [{ id: 'r1', name: 'Cucina' }], discount: 0, totalCost: 100, customModules: [] });
const member = (user_id, workspace_id, role) => ({ id: `${workspace_id}:${user_id}`, user_id, workspace_id, role });
const tables = call => call.filter(c => c.table !== 'workspace_members');
const filtered = (call, column, value) => call.filters.some(([k, v]) => k === column && v === value);

/** An account invited into another impresa, with that one selected. */
async function invited(userId, seed = {}) {
  const fake = use({ workspace_members: [member(userId, `ws_${userId}`, 'owner'), member(userId, 'ws_boss', 'member')], ...seed }, { migrated: true });
  await workspace.refreshWorkspaces(userId);
  assert.equal(workspace.selectWorkspace(userId, 'ws_boss'), true);
  return fake;
}

test('the personal workspace keeps today’s database; another one gets its own, and caches are not shared', async () => {
  const userId = 'alice';
  await offline.setUserScope(userId);
  await offline.saveClient({ id: 'mine', name: 'Mio' }, userId);
  assert.equal(workspace.userScope(userId), 'alice');

  await invited(userId);
  assert.equal(workspace.userScope(userId), 'alice~ws_boss');
  // Until the screens take the new scope, nothing is read or written.
  await assert.rejects(offline.getAllClientsWithQuotes(userId), /OFFLINE_SCOPE_CHANGED/);
  await offline.setUserScope(userId);
  assert.deepEqual(await offline.getAllClientsWithQuotes(userId), []);
  await offline.stageClient(info('theirs'), 'createClient', userId);
  assert.equal(await offline.pendingCount(userId), 1);

  workspace.selectWorkspace(userId, 'ws_alice');
  await offline.setUserScope(userId);
  assert.deepEqual((await offline.getAllClientsWithQuotes(userId)).map(c => c.info.id), ['mine']);
  assert.equal(await offline.pendingCount(userId), 0);
  const names = await databaseNames();
  assert.ok(names.includes('the_myllo_offline_alice') && names.includes('the_myllo_offline_alice~ws_boss'));
});

test('only a current membership can be selected, and the role follows the selection', async () => {
  await invited('rita');
  assert.equal(workspace.selectWorkspace('rita', 'ws_stranger'), false);
  globalThis.__session = { userId: 'rita', workspaceId: 'ws_boss' };
  assert.deepEqual(useRole(), { role: 'member', workspaceId: 'ws_boss', isOwner: false, canWrite: true, shared: true });
  workspace.selectWorkspace('rita', 'ws_rita');
  globalThis.__session = { userId: 'rita', workspaceId: 'ws_rita' };
  assert.deepEqual(useRole(), { role: 'owner', workspaceId: 'ws_rita', isOwner: true, canWrite: true, shared: false });
});

test('a lost membership is warned first, then its database and drafts are removed; the personal one stays', async () => {
  const userId = 'bruno';
  await offline.setUserScope(userId);
  await offline.saveClient({ id: 'own', name: 'Mio' }, userId);
  const fake = await invited(userId);
  await offline.setUserScope(userId);
  await offline.saveClient({ id: 'shared', name: 'Loro' }, userId);
  await offline.stageNewQuote('shared', quote('q-shared'), userId);
  await drafts.saveRoomDraft(drafts.idbDraftStorage, userId, 'q-shared', 'r1', { id: 'r1' });

  // A list read while the browser session belongs to someone else proves nothing.
  fake.tables.workspace_members.splice(1, 1);
  globalThis.__signedIn = 'someone-else';
  await workspace.refreshWorkspaces(userId);
  assert.deepEqual(workspace.readWorkspaces(userId).lost, []);

  globalThis.__signedIn = userId;
  await workspace.refreshWorkspaces(userId);
  assert.deepEqual(workspace.readWorkspaces(userId).lost, ['ws_boss']);
  // Still selected and intact until the user has seen the warning.
  assert.equal(workspace.activeWorkspaceId(userId), 'ws_boss');
  assert.equal(await cleanup.pendingLostChanges(userId, 'ws_boss'), 1);
  assert.ok((await databaseNames()).includes('the_myllo_offline_bruno~ws_boss'));

  await cleanup.removeLostWorkspace(userId, 'ws_boss');
  assert.ok(!(await databaseNames()).includes('the_myllo_offline_bruno~ws_boss'));
  assert.equal(await drafts.loadRoomDraft(drafts.idbDraftStorage, userId, 'q-shared', 'r1'), null);
  assert.equal(workspace.activeWorkspaceId(userId), 'ws_bruno');
  assert.deepEqual(workspace.readWorkspaces(userId).lost, []);
  await offline.setUserScope(userId);
  assert.deepEqual((await offline.getAllClientsWithQuotes(userId)).map(c => c.info.id), ['own']);
  await assert.rejects(cleanup.removeLostWorkspace(userId, 'ws_bruno'), /WORKSPACE_PERSONAL_PROTECTED/);
  await assert.rejects(offline.deleteScopeDatabase('bruno'), /OFFLINE_SCOPE_PROTECTED/);
});

test('counting a workspace with no local database creates none', async () => {
  assert.equal(await cleanup.pendingLostChanges('nobody', 'ws_never'), 0);
  assert.ok(!(await databaseNames()).includes('the_myllo_offline_nobody~ws_never'));
});

test('the archive of an impresa the account was removed from never replaces the local copy', async () => {
  const fake = await invited('carla');
  globalThis.__signedIn = 'carla';
  fake.tables.workspace_members.splice(1, 1);
  await assert.rejects(archive.fetchCompleteArchive('carla'), /WORKSPACE_ACCESS_LOST/);
});

test('without migration 0004 every request is scoped by user_id, with no workspace_id anywhere', async () => {
  const fake = use({});
  await db.createClient(info('c1'), 'dora');
  await db.createQuote('c1', quote('q1'), 'dora');
  await db.updateClient(info('c1', { name: 'Nuovo' }), 'dora');
  assert.equal((await db.getClientsWithQuotes('dora'))[0].quotes.length, 1);
  await db.upsertCompanySettings('dora', { companyName: 'Ditta' });
  await db.deleteQuote('q1', 'dora');
  await db.deleteClient('c1', 'dora');
  assert.ok(tables(fake.calls).every(c => !c.filters.some(([k]) => k === 'workspace_id') && !c.payload?.workspace_id));
  assert.equal(fake.tables.clients.length, 0);
});

test('a missing table is not a lost membership', async () => {
  await invited('elena');
  globalThis.__signedIn = 'elena';
  workspace.selectWorkspace('elena', 'ws_elena');
  use({});
  assert.deepEqual(await workspace.refreshWorkspaces('elena'), { available: false, memberships: [] });
  assert.deepEqual(workspace.readWorkspaces('elena').lost, []);
  assert.deepEqual(await workspace.rowScope('elena'), ['user_id', 'elena']);
});

test('with 0004 the personal workspace reads by workspace_id and lets the database fill it on insert', async () => {
  const fake = use({
    workspace_members: [member('fabio', 'ws_fabio', 'owner')],
    clients: [
      { id: 'by-colleague', user_id: 'gina', workspace_id: 'ws_fabio' },
      { id: 'elsewhere', user_id: 'fabio', workspace_id: 'ws_other' },
    ],
  }, { migrated: true });
  assert.deepEqual((await db.getClientsWithQuotes('fabio')).map(c => c.info.id), ['by-colleague']);
  await db.createClient(info('new'), 'fabio');
  assert.ok(!('workspace_id' in fake.tables.clients.at(-1)));
  // The owner edits what a collaborator created.
  await db.updateClient(info('by-colleague', { name: 'Corretto' }), 'fabio');
  assert.equal(fake.tables.clients[0].name, 'Corretto');
});

test('in another impresa every write and delete carries its workspace_id', async () => {
  const fake = await invited('gino', {
    clients: [{ id: 'own', user_id: 'gino', workspace_id: 'ws_gino' }],
    company_settings: [{ user_id: 'boss', workspace_id: 'ws_boss', settings: { companyName: 'Capo' } }],
  });
  await db.createClient(info('c'), 'gino');
  await db.createQuote('c', quote('q'), 'gino');
  assert.equal(fake.tables.clients.at(-1).workspace_id, 'ws_boss');
  assert.equal(fake.tables.quotes.at(-1).workspace_id, 'ws_boss');
  assert.equal(fake.tables.quotes.at(-1).user_id, 'gino');
  await db.updateQuote(quote('q'), 'gino');
  assert.deepEqual((await db.getClientsWithQuotes('gino')).map(c => c.info.id), ['c']);
  assert.deepEqual(await db.getCompanySettings('gino'), { companyName: 'Capo' });
  await db.deleteQuote('q', 'gino');
  await db.restoreQuote('q', 'gino');
  await db.deleteClient('c', 'gino');
  const scoped = tables(fake.calls).filter(c => c.op !== 'insert' && c.columns !== 'id, revision, deleted_at');
  assert.ok(scoped.length > 5 && scoped.every(c => filtered(c, 'workspace_id', 'ws_boss')));
  assert.equal(fake.tables.clients[0].deleted_at, null);

  // A collaborator cannot delete for good nor change the company settings.
  const before = fake.calls.length;
  await assert.rejects(db.purgeClient('c', 'gino'), error => error.code === '42501');
  await assert.rejects(db.upsertCompanySettings('gino', {}), error => error.status === 403);
  await db.purgeExpiredTrash('gino');
  assert.equal(fake.calls.length, before);
});

test('a switch while a write is being prepared does not redirect it', async () => {
  const fake = await invited('ivo');
  const writing = db.createClient(info('late'), 'ivo');
  workspace.selectWorkspace('ivo', 'ws_ivo');
  await writing;
  assert.equal(fake.tables.clients.at(-1).workspace_id, 'ws_boss');
});
