// Customer link seen by the professional (#57): pure summary of shares and responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeClientLink } from '../src/domain/clientLink.ts';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const share = (id, over = {}) => ({ id, quoteId: 'q', revisionId: 'r2', expiresAt: '2027-01-15T23:00:00Z', createdBy: 'u', createdAt: '2026-12-01T10:00:00Z', viewCount: 0, ...over });
const answer = (id, over = {}) => ({ id, shareId: 's1', revisionId: 'r2', kind: 'question', createdAt: '2026-12-02T10:00:00Z', ...over });

test('nothing sent: nothing to show', () => {
  assert.equal(summarizeClientLink([], [], null, NOW), null);
});

test('active link: latest expiry, first and last opening, only of the current revision', () => {
  const s = summarizeClientLink([
    share('s1', { firstViewedAt: '2026-12-03T08:00:00Z', lastViewedAt: '2026-12-05T08:00:00Z', viewCount: 2 }),
    share('s2', { expiresAt: '2027-02-01T00:00:00Z', firstViewedAt: '2026-12-02T08:00:00Z', lastViewedAt: '2026-12-02T08:00:00Z', viewCount: 1 }),
    share('old', { revisionId: 'r1', firstViewedAt: '2026-11-01T08:00:00Z', viewCount: 5 }),
  ], [], 'r2', NOW);
  assert.deepEqual(s.link, { kind: 'active', expiresAt: '2027-02-01T00:00:00Z' });
  assert.equal(s.firstOpenedAt, '2026-12-02T08:00:00Z');
  assert.equal(s.lastOpenedAt, '2026-12-05T08:00:00Z');
  assert.equal(s.openCount, 3);
  assert.deepEqual(s.liveShareIds, ['s1', 's2', 'old'], 'revoking also silences older links');
});

test('revoked, expired, superseded', () => {
  assert.deepEqual(summarizeClientLink([share('s1', { revokedAt: '2026-12-10T10:00:00Z' })], [], 'r2', NOW).link, { kind: 'revoked', at: '2026-12-10T10:00:00Z' });
  assert.deepEqual(summarizeClientLink([share('s1', { expiresAt: '2026-12-20T23:00:00Z' })], [], 'r2', NOW).link, { kind: 'expired', at: '2026-12-20T23:00:00Z' });
  const old = summarizeClientLink([share('s1', { revisionId: 'r1' })], [], 'r2', NOW);
  assert.deepEqual(old.link, { kind: 'superseded' });
  assert.deepEqual(old.liveShareIds, ['s1']);
  assert.deepEqual(summarizeClientLink([share('s1', { revisionId: 'r1', revokedAt: '2026-12-10T10:00:00Z' })], [], 'r2', NOW).link, { kind: 'superseded' });
});

test('answers newest first, marked when they refer to a replaced version', () => {
  const s = summarizeClientLink([share('s1')], [answer('a', { revisionId: 'r1' }), answer('b', { kind: 'accept', createdAt: '2026-12-09T10:00:00Z' })], 'r2', NOW);
  assert.deepEqual(s.responses.map(r => [r.id, r.older]), [['b', false], ['a', true]]);
});
