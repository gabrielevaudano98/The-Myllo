import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Vercel compiles api/*.ts to .js but keeps import specifiers as written. Without
// rewriteRelativeImportExtensions the deployed functions import "./_lib/x.ts" and
// crash at startup with ERR_MODULE_NOT_FOUND (production incident, 20/12/2026).
test('tsconfig rewrites relative .ts imports for the Vercel functions', () => {
  const tsconfig = readFileSync(new URL('../tsconfig.json', import.meta.url), 'utf8');
  assert.match(tsconfig, /"rewriteRelativeImportExtensions":\s*true/);
});

test('api functions import local modules only through relative .ts paths that the rewrite covers', () => {
  const dir = new URL('../api/', import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    for (const [, spec] of source.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)) {
      if (spec.startsWith('node:') || !spec.startsWith('.')) continue;
      assert.match(spec, /\.ts$/, `${file}: ${spec} must end in .ts so it is rewritten to .js`);
    }
  }
});
