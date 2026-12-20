import assert from 'node:assert/strict';
import test from 'node:test';
import { EMAIL_BASE64_LIMIT as L, LIGHT_TIERS, encodedSize, planEmailAttachment, canSend, scaledSize } from '../src/domain/emailAttachment.ts';

const attempt = (i, base64Length, imageCount = 4) => ({ tier: LIGHT_TIERS[i], base64Length, imageCount });

test('encodedSize matches real base64', () => {
  for (const n of [0, 1, 2, 3, 4, 1000, 1001]) assert.equal(encodedSize(n), Buffer.alloc(n).toString('base64').length);
});
test('document just below the limit is sent as is', () => {
  const plan = planEmailAttachment(L, true, []);
  assert.equal(plan.kind, 'send-original');
  assert.equal(canSend(L), true);
});
test('document just above the limit gets the gentlest copy that fits', () => {
  const plan = planEmailAttachment(L + 1, true, [attempt(0, L + 5), attempt(1, L - 100), attempt(2, 1000)]);
  assert.equal(plan.kind, 'offer-light');
  assert.equal(plan.attempt.tier.id, 'light-2');
  assert.equal(plan.attempt.imageCount, 4);
  assert.equal(canSend(L + 1), false);
});
test('incompressible document is blocked with a clear message, nothing removed', () => {
  const plan = planEmailAttachment(9_000_000, true, [attempt(0, 8_000_000), attempt(1, 7_000_000), attempt(2, 6_000_000)]);
  assert.equal(plan.kind, 'blocked');
  assert.equal(plan.reason, 'incompressible');
  assert.match(plan.message, /supera il limite/);
  assert.match(plan.message, /Nessun allegato è stato rimosso/);
});
test('oversized text-only PDF is blocked', () => {
  const plan = planEmailAttachment(L + 10, false, []);
  assert.equal(plan.kind, 'blocked');
  assert.equal(plan.reason, 'no-images');
});
test('scaledSize downsizes keeping ratio and never enlarges', () => {
  assert.deepEqual(scaledSize(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(scaledSize(800, 600, 1600), { width: 800, height: 600 });
});
