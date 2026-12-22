import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// #37: one component tree, no re-export shims, no dead modules, no shadow type declarations,
// adapters behind src/services. Guards the layout described in docs/ARCHITECTURE.md.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, file), 'utf8');
const walk = (dir, out = []) => {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(path, out); else out.push(path);
  }
  return out;
};
const sources = dir => walk(dir).filter(file => /\.(tsx?|mjs)$/.test(file) && !file.endsWith('.d.ts'));

test('a single component tree: features in src/components, primitives in components/ui', () => {
  assert.deepEqual(readdirSync(join(root, 'components')), ['ui'], 'root components/ holds only the ui primitives');
  for (const gone of ['hooks', 'constants.ts', 'src/types.ts', 'src/components/ui', 'src/pages/App.tsx']) {
    assert.equal(existsSync(join(root, gone)), false, `${gone} was merged into the canonical tree`);
  }
  const names = new Map();
  for (const file of [...sources('src/components'), ...sources('components/ui')]) {
    const name = file.split('/').pop();
    if (name === 'index.ts') continue;
    assert.equal(names.has(name), false, `${name} exists twice: ${names.get(name)} and ${file}`);
    names.set(name, file);
  }
});

test('components and pages are implementations, not re-export aliases', () => {
  const onlyReexports = source => source
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    .split(/;|\n/).map(line => line.trim()).filter(Boolean)
    .every(line => /^(?:import\s.+\sfrom\s|export\s(?:\*|\{[^}]*\})(?:\sfrom\s.+)?$|export\s+(?:const\s+\w+\s*=\s*\w+|default\s+\w+)$)/.test(line));
  for (const file of [...sources('src/components'), ...sources('src/pages'), ...sources('components/ui')]) {
    if (file.endsWith('/index.ts')) continue;
    assert.equal(onlyReexports(read(file)), false, `${file} only forwards another module: import the implementation`);
  }
});

const specifiers = source => [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+|src=)['"]([^'"]+)['"]/g)].map(m => m[1]);
const resolveSpecifier = (from, spec) => {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const base = spec.startsWith('/') ? join(root, spec) : resolve(dirname(join(root, from)), spec);
  for (const ext of ['', '.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx']) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return relative(root, candidate);
  }
  return null;
};

test('every app module is reachable from the entry point or a test', () => {
  const entries = ['index.html', 'index.tsx', 'client.html', ...walk('tests').filter(file => /\.(tsx?|mjs|html)$/.test(file))];
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiers(read(file))) {
      const target = resolveSpecifier(file, spec);
      if (target && !target.startsWith('node_modules')) queue.push(target);
    }
  }
  const dead = [...sources('src'), ...sources('components')].filter(file => /\.tsx?$/.test(file) && !seen.has(file));
  assert.deepEqual(dead, [], `modules nobody imports (delete them or wire them in):\n${dead.join('\n')}`);
});

test('no ambient declarations shadow real modules', () => {
  for (const file of walk('src').filter(name => name.endsWith('.d.ts'))) {
    assert.doesNotMatch(read(file), /declare module\s+['"](?:\.|src\/)/, `${file}: types come from the .ts module itself`);
  }
});

test('dependencies: no Supabase packages, build and native tooling in devDependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  const runtime = Object.keys(pkg.dependencies);
  assert.deepEqual(runtime.filter(name => name.startsWith('@supabase/')), []);
  for (const tool of ['tailwindcss', 'autoprefixer', 'postcss', 'sharp', '@capacitor/assets', '@capacitor/cli']) {
    assert.ok(!runtime.includes(tool) && tool in pkg.devDependencies, `${tool} is build tooling`);
  }
  for (const file of [...sources('src'), ...sources('components'), ...sources('api')]) {
    assert.doesNotMatch(read(file), /from\s+['"]@supabase\//, `${file} imports a removed package`);
  }
});

test('the UI reaches Neon only through src/services adapters', () => {
  const ui = ['index.tsx', 'src/App.tsx', ...['src/pages', 'src/components', 'src/hooks', 'src/contexts', 'src/navigation', 'components'].flatMap(sources)];
  for (const file of ui) {
    for (const spec of specifiers(read(file))) assert.doesNotMatch(spec, /integrations\//, `${file} imports ${spec}`);
  }
});

const auth = await (async () => {
  const compiled = await build({
    entryPoints: [join(root, 'src/services/auth.ts')], bundle: true, write: false, format: 'esm',
    plugins: [{
      name: 'stub-neon',
      setup(b) {
        b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
        b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: `export const neonAuth = { name: 'synthetic-auth' };
            export const dataApi = { auth: {
              getSession: () => globalThis.__session(),
              onAuthStateChange: callback => { globalThis.__listener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
            } };`,
          loader: 'js',
        }));
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
})();

test('auth adapter: token, missing session and SDK failure (no backend)', async () => {
  assert.equal(auth.authClient.name, 'synthetic-auth');
  globalThis.__session = async () => ({ data: { session: { access_token: 'synthetic-token' } } });
  assert.equal(await auth.getAccessToken(), 'synthetic-token');
  globalThis.__session = async () => ({ data: { session: null } });
  assert.equal(await auth.getAccessToken(), null);
  globalThis.__session = async () => ({ data: null });
  assert.equal(await auth.getAccessToken(), null);
  globalThis.__session = async () => { throw new Error('synthetic outage'); };
  await assert.rejects(auth.getAccessToken(), /synthetic outage/);
  const events = [];
  const { data } = auth.onAuthStateChange(event => events.push(event));
  globalThis.__listener('SIGNED_OUT');
  assert.deepEqual(events, ['SIGNED_OUT']);
  assert.equal(typeof data.subscription.unsubscribe, 'function');
});

// #37 / ADR 0010: logical feature grouping (auth, clients, quotes, catalog, settings, shared) without moving files.
test('every source file belongs to exactly one documented feature', () => {
  const map = JSON.parse(read('docs/feature-map.json'));
  assert.deepEqual(Object.keys(map.features).sort(), ['auth', 'catalog', 'clients', 'quotes', 'settings', 'shared']);
  for (const [name, feature] of Object.entries(map.features)) {
    assert.ok(feature.owner, `${name} has an owner`);
    const all = map.roots.flatMap(sources);
    for (const pattern of feature.files) assert.ok(all.some(file => new RegExp(pattern).test(file)), `${name}: pattern ${pattern} matches nothing (stale map)`);
  }
  for (const file of map.roots.flatMap(sources)) {
    const owners = Object.entries(map.features).filter(([, f]) => f.files.some(p => new RegExp(p).test(file))).map(([name]) => name);
    assert.equal(owners.length, 1, `${file} must belong to exactly one feature in docs/feature-map.json (found: ${owners.join(', ') || 'none'})`);
  }
});

test('feature boundary: the auth feature owns every Neon client import', () => {
  const importers = sources('src').filter(file => specifiers(read(file)).some(spec => /integrations\/neon\/client$/.test(spec)));
  for (const file of importers) assert.ok(file.startsWith('src/services/'), `${file} reaches Neon outside the services adapters`);
});
