import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyBlobs, cleanupPlan, summarizeEstimate, isQuotaError, formatBytes } from '../src/domain/storageUsage.ts';

const blobs = ['ref', 'render', 'renderPending', 'orphan', 'queued'].map((hash, i) => ({ hash, size: (i + 1) * 1000 }));
const quotes = [
  { id: 'q1', quote_data: { rooms: [{ referencePhotos: [{ blobRef: 'ref' }] }], renderingPhotos: [{ blobRef: 'render' }] } },
  { id: 'q2', quote_data: { rooms: [], renderingPhotos: [{ blobRef: 'renderPending' }] } },
];
const queue = [{ payload: { quote: { id: 'q2', renderingPhotos: [{ blobRef: 'queued' }] } } }];

test('separates rebuildable cache, local-only originals and orphans', () => {
  const c = classifyBlobs({ blobs, quotes, queue });
  assert.deepEqual(c.rebuildable.hashes, ['render']);
  assert.deepEqual(c.orphan.hashes, ['orphan']);
  assert.deepEqual(c.localOnly.hashes.sort(), ['queued', 'ref', 'renderPending']);
  assert.equal(c.orphan.bytes, 4000);
});

test('cleanup never includes unsynced or reference photos, even if requested', () => {
  const c = classifyBlobs({ blobs, quotes, queue });
  const plan = cleanupPlan(c, ['orphan', 'rebuildable']);
  assert.deepEqual(plan.hashes.sort(), ['orphan', 'render']);
  assert.equal(plan.bytes, 6000);
  assert.deepEqual(cleanupPlan(c, []).hashes, []);
});

test('a hash shared by a synced rendering and an unsynced reference stays local-only', () => {
  const c = classifyBlobs({ blobs: [{ hash: 'h', size: 5 }], quotes: [
    { id: 'a', quote_data: { renderingPhotos: [{ blobRef: 'h' }] } },
    { id: 'b', quote_data: { rooms: [{ referencePhotos: [{ blobRef: 'h' }] }] } }] , queue: [] });
  assert.deepEqual(c.localOnly.hashes, ['h']);
  assert.equal(cleanupPlan(c, ['rebuildable', 'orphan']).count, 0);
});

test('an unreadable queue entry blocks all cleanup', () => {
  const c = classifyBlobs({ blobs, quotes, queue, queueUnreadable: true });
  assert.equal(c.blocked, true);
  assert.equal(cleanupPlan(c, ['orphan', 'rebuildable']).count, 0);
});

test('estimate: missing or invalid values report unavailable; thresholds', () => {
  assert.equal(summarizeEstimate(undefined).available, false);
  assert.equal(summarizeEstimate({ usage: 5 }).level, 'unknown');
  assert.equal(summarizeEstimate({ usage: 10, quota: 100 }).level, 'ok');
  assert.equal(summarizeEstimate({ usage: 85, quota: 100 }).level, 'warning');
  assert.equal(summarizeEstimate({ usage: 99, quota: 100 }).level, 'critical');
});

test('quota error detection and byte formatting', () => {
  assert.equal(isQuotaError({ name: 'QuotaExceededError' }), true);
  assert.equal(isQuotaError(new Error('boom')), false);
  assert.equal(formatBytes(2 * 1024 * 1024), '2,0 MB');
});
