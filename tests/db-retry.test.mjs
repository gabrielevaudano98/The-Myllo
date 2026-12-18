import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const compiled = await build({
  entryPoints: ['src/services/db.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{
    name: 'stub-data-api',
    setup(build) {
      build.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const supabase = { from: (...args) => globalThis.__fakeDataApi(...args) };',
        loader: 'js',
      }));
    },
  }],
});
const db = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('a repeated client creation acknowledges only the exact existing owner record', async () => {
  const duplicate = { code: '23505', message: 'unique conflict' };
  let sameOwner = true;
  globalThis.__fakeDataApi = table => {
    assert.equal(table, 'clients');
    return {
      insert: () => ({ select: () => ({ single: async () => ({ error: duplicate }) }) }),
      select: () => ({ match: filter => {
        assert.deepEqual(filter, { id: 'c', user_id: 'u' });
        return { single: async () => sameOwner ? { data: { id: 'c' } } : { error: { code: 'PGRST116' } } };
      } }),
    };
  };
  assert.deepEqual(await db.createClient({ id: 'c' }, 'u'), { id: 'c' });
  sameOwner = false;
  await assert.rejects(db.createClient({ id: 'c' }, 'u'), error => error === duplicate);
});
