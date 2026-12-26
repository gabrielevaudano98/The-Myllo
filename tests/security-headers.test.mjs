import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const rule = config.headers.find(item => item.source === '/(.*)');
const headers = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]));
const csp = Object.fromEntries((headers['Content-Security-Policy'] ?? headers['Content-Security-Policy-Report-Only']).split(';').map(part => part.trim()).filter(Boolean).map(part => {
  const [name, ...values] = part.split(/\s+/);
  return [name, values];
}));

test('headers apply to every route', () => assert.ok(rule));
test('CSP is strict: no unsafe script sources and no wildcard fallback', () => {
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.deepEqual(csp['script-src'], ["'self'"]);
  for (const [name, values] of Object.entries(csp)) {
    assert.ok(!values.includes('*'), `${name} must not allow *`);
    if (name !== 'style-src') assert.ok(!values.includes("'unsafe-inline'") && !values.includes("'unsafe-eval'"), name);
  }
  assert.ok(!csp['style-src'].includes("'unsafe-eval'"));
});
test('CSP allows only what the app uses', () => {
  assert.deepEqual(csp['font-src'], ["'self'"]);
  // Private attachments are shown from signed storage URLs (production and staging cells, docs/SPIKE-004-provider.md §6).
  assert.deepEqual(csp['img-src'], ["'self'", 'data:', 'blob:', 'https://*.storage.c-9.eu-central-1.aws.neon.tech', 'https://*.storage.c-10.eu-central-1.aws.neon.tech']);
  assert.deepEqual(csp['connect-src'], ["'self'", 'https://*.neon.tech']);
  assert.ok(csp['frame-src'].includes('blob:'));
  assert.ok(csp['worker-src'].includes('blob:'));
  assert.deepEqual(csp['base-uri'], ["'self'"]);
  assert.deepEqual(csp['form-action'], ["'self'"]);
});
test('framing and upgrades are locked down', () => {
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  // Report-Only first: browsers ignore upgrade-insecure-requests in this mode, so it is added when the policy is enforced.
  if ('Content-Security-Policy-Report-Only' in headers) assert.ok(!('upgrade-insecure-requests' in csp));
  else assert.ok('upgrade-insecure-requests' in csp);
});
test('privacy and hardening headers are present', () => {
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  const permissions = headers['Permissions-Policy'];
  for (const feature of ['geolocation=()', 'microphone=(self)', 'payment=()']) assert.ok(permissions.includes(feature), feature);
  assert.match(headers['Strict-Transport-Security'], /max-age=\d{7,}/);
});
test('index.html has no inline script that the CSP would block', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
  assert.ok(!/\son\w+=/i.test(html));
});
