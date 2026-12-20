import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText, scanFiles } from '../scripts/secret-scan.mjs';

// Fake values are assembled at runtime so this file never trips the scanner itself.
const fake = {
  resend: 're_' + 'a1B2c3D4e5F6g7H8i9J0k1L2',
  aws: 'AKIA' + 'ABCDEFGHIJKLMNOP',
  github: 'ghp_' + 'x'.repeat(36),
  pem: '-----BEGIN ' + 'PRIVATE KEY-----',
  db: 'postgres://app_user:' + 'Sup3rS3cretPw' + '@ep-cool-123.eu-central-1.aws.neon.tech/db',
  jwt: ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'abcdefghij1234567'].join('.'),
};

test('detects each known secret shape', () => {
  for (const [name, value] of Object.entries(fake)) {
    assert.equal(scanText(`const x = "${value}";`).length, 1, name);
  }
});

test('reports line numbers and never the value', () => {
  const hits = scanText(`ok\nkey=${fake.aws}\n`);
  assert.deepEqual(hits, [{ line: 2, rule: 'aws-access-key' }]);
});

test('ignores ordinary code, placeholders and local databases', () => {
  const clean = [
    'const re_render = 1;',
    'RESEND_API_KEY=re_xxx',
    'postgres://user:password@localhost:5432/db',
    'postgres://user:${PASSWORD}@host/db',
    'const id = crypto.randomUUID();',
  ].join('\n');
  assert.deepEqual(scanText(clean), []);
});

test('honours the explicit ignore marker', () => {
  assert.deepEqual(scanText(`${fake.aws} // secret-scan:ignore`), []);
});

test('scanFiles skips lockfiles and binary-like files', () => {
  const files = { 'a.ts': `x=${fake.github}`, 'package-lock.json': fake.github, 'b.png': fake.github };
  const found = scanFiles(Object.keys(files), file => files[file]);
  assert.deepEqual(found.map(f => f.file), ['a.ts']);
});
