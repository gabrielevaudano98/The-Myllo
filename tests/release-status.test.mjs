import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../scripts/release-status.mjs';

test('release progress distinguishes open critical issues, completed and other closures; excludes PRs', () => {
  const list = [
    { title: '[P0] Open', state: 'open' },
    { title: '[P1] Open', state: 'open' },
    { title: 'Done', state: 'closed', state_reason: 'completed' },
    { title: 'Deferred', state: 'closed', state_reason: 'not_planned' },
    { title: 'Duplicate', state: 'closed', state_reason: 'duplicate' },
    { title: 'Unspecified', state: 'closed' },
    { title: '[P0] PR', state: 'open', pull_request: {} },
  ];
  assert.deepEqual(summarize(list), { total: 6, open: 2, critical: 1, completed: 1, otherClosed: 3 });
});
