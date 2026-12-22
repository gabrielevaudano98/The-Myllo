// Bundle one build of the data layer (db, offline, archive) against the Data API stand-in: the
// current sources, the released 0.0.3 ones (git show) or 0.0.3 plus the rollback patch. Each load is
// a separate module instance, i.e. a separate browser tab after a reload.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { build } from 'esbuild';
import 'fake-indexeddb/auto';
import { ROOT } from './cluster.mjs';

export const RELEASE_003 = 'ce6eb1b';
export const ROLLBACK_PATCH = join(ROOT, 'tests/compat-004/rollback-0.0.3.1.patch');
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
export const releaseSkip = (() => { try { git('cat-file', '-e', `${RELEASE_003}^{commit}`); return false; } catch { return 'release commit ce6eb1b not available (shallow clone)'; } })();

/** Sources of the files the rollback patch touches, applied to 0.0.3 in a temporary directory. */
export function patchedSources() {
  const patch = readFileSync(ROLLBACK_PATCH, 'utf8');
  const files = [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map(m => m[1]);
  const added = new Set([...patch.matchAll(/^--- \/dev\/null\n\+\+\+ b\/(.+)$/gm)].map(m => m[1]));
  const dir = mkdtempSync(join(tmpdir(), 'myllo-patch-'));
  try {
    for (const file of files) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      if (!added.has(file)) writeFileSync(join(dir, file), git('show', `${RELEASE_003}:${file}`));
    }
    execFileSync('git', ['apply', ROLLBACK_PATCH], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    return new Map(files.map(file => [file, readFileSync(join(dir, file), 'utf8')]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const bundles = new Map();
async function bundle(version) {
  const old = version !== 'current';
  const files = old ? new Set(git('ls-tree', '-r', '--name-only', RELEASE_003).split('\n')) : null;
  const overrides = version === '0.0.3.1' ? patchedSources() : new Map();
  const exports = ['db:src/services/db.ts', 'offline:src/services/offline.ts', 'archive:src/services/archiveSnapshot.ts',
    ...(old ? [] : ['workspace:src/services/workspace.ts', 'revisionOps:src/services/outbox/revisionOps.ts',
      'revisions:src/services/remote/revisions.ts', 'catalog:src/services/remote/catalog.ts', 'followUps:src/services/remote/followUps.ts'])];
  const contents = exports.map(e => { const [name, path] = e.split(':'); return `export * as ${name} from './${path}';`; }).join('\n');
  const out = await build({
    stdin: { contents, resolveDir: ROOT, sourcefile: 'entry.ts', loader: 'ts' },
    bundle: true, write: false, format: 'esm', logLevel: 'silent', absWorkingDir: ROOT,
    plugins: [{
      name: 'compat',
      setup(b) {
        b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'client', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const dataApi = { from: (...a) => globalThis.__compat.api.from(...a), rpc: (...a) => globalThis.__compat.api.rpc(...a) };\nexport const neonAuth = { getSession: (...a) => globalThis.__compat.getSession(...a) };' }));
        if (!old) return;
        b.onResolve({ filter: /^\./ }, args => {
          const base = posix.join(args.importer === 'entry.ts' || !args.importer || args.namespace !== 'git' ? '.' : posix.dirname(args.importer), args.path);
          const path = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(file => files.has(file));
          return path ? { path, namespace: 'git' } : undefined;
        });
        b.onLoad({ filter: /.*/, namespace: 'git' }, args => ({ contents: overrides.get(args.path) ?? git('show', `${RELEASE_003}:${args.path}`), loader: args.path.endsWith('x') ? 'tsx' : 'ts' }));
      },
    }],
  });
  return out.outputFiles[0].text;
}

let tab = 0;
/** version: 'current' | '0.0.3' | '0.0.3.1'. A fresh module instance on every call. */
export async function loadBuild(version) {
  if (!bundles.has(version)) bundles.set(version, await bundle(version));
  return import('data:text/javascript;base64,' + Buffer.from(`${bundles.get(version)}\n// tab ${++tab}`).toString('base64'));
}

/** Browser globals the data layer needs; returns the handle the tests drive. */
export function browser(userId) {
  const storage = new Map();
  const tails = new Map();
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  define('window', new EventTarget());
  define('localStorage', { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k), clear: () => storage.clear() });
  define('navigator', {
    onLine: true,
    locks: {
      request(name, options, callback) {
        const task = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
        tails.set(name, task.catch(() => {}));
        return task;
      },
    },
  });
  const handle = {
    userId, api: null,
    getSession: async () => ({ data: { user: { id: handle.userId }, session: { userId: handle.userId, expiresAt: new Date(Date.now() + 3_600_000).toISOString() } } }),
  };
  globalThis.__compat = handle;
  return handle;
}
