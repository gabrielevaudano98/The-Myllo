import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enforce, ENFORCING, REPORT_ONLY } from '../scripts/csp-enforce.mjs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const cspOf = c => c.headers.flatMap(rule => rule.headers).filter(h => h.key === ENFORCING || h.key === REPORT_ONLY);

test('enforce renames the header, keeps every directive and adds upgrade-insecure-requests', () => {
  const [before] = cspOf(config);
  const [after, ...rest] = cspOf(enforce(config));
  assert.equal(rest.length, 0);
  assert.equal(after.key, ENFORCING);
  const directives = value => value.split(';').map(part => part.trim()).filter(Boolean);
  assert.deepEqual(directives(after.value).filter(d => d !== 'upgrade-insecure-requests'), directives(before.value).filter(d => d !== 'upgrade-insecure-requests'));
  assert.ok(directives(after.value).includes('upgrade-insecure-requests'));
});
test('enforce is idempotent and does not touch other headers or the input', () => {
  const once = enforce(config);
  assert.deepEqual(enforce(once), once);
  const others = c => c.headers.flatMap(rule => rule.headers).filter(h => ![ENFORCING, REPORT_ONLY].includes(h.key));
  assert.deepEqual(others(once), others(config));
  assert.ok(cspOf(config).length === 1);
});
test('enforce refuses a config without a CSP', () => assert.throws(() => enforce({ headers: [{ source: '/', headers: [] }] })));
