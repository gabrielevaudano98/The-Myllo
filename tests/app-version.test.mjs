import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatAppVersion, APP_VERSION } from '../src/utils/appVersion.ts';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('displayed version follows the package.json version format', () => {
  const label = formatAppVersion(pkg.version);
  assert.equal(label, `v${pkg.version}`);
  assert.match(label, /^v\d+\.\d+\.\d+$/);
});

test('short commit is appended when injected', () => {
  assert.equal(formatAppVersion('1.2.3', 'abc1234'), 'v1.2.3 (abc1234)');
});

test('without build-time injection the fallback is dev', () => {
  assert.equal(APP_VERSION, 'dev');
  assert.equal(formatAppVersion(APP_VERSION), 'dev');
});
