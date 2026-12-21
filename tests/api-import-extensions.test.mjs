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
  const files = readdirSync(dir, { recursive: true }).map(String).filter((name) => name.endsWith('.ts'));
  assert.ok(files.some((name) => name.includes('_lib')), 'helpers under api/_lib are scanned');
  for (const file of files) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    for (const [, spec] of source.matchAll(/(?:^import|\bfrom)\s*['"]([^'"]+)['"]/gm)) {
      if (spec.startsWith('node:') || !spec.startsWith('.')) continue;
      assert.match(spec, /\.ts$/, `${file}: ${spec} must end in .ts so it is rewritten to .js`);
    }
  }
});
