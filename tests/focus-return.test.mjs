import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickFocusTarget } from '../src/domain/focusReturn.ts';

const node = (name, isConnected = true) => ({ name, isConnected });

test('focus returns to the opener while it is still in the document', () => {
  const opener = node('new-client');
  const byId = node('by-id');
  assert.equal(pickFocusTarget(opener, () => byId, () => node('heading')), opener);
});

test('a detached opener is replaced by the control with the same id', () => {
  const replacement = node('edit-client');
  assert.equal(pickFocusTarget(node('old', false), () => replacement, () => node('heading')), replacement);
  assert.equal(pickFocusTarget(null, () => replacement, () => node('heading')), replacement);
});

test('falls back to the page heading when the opener and its id are gone', () => {
  const heading = node('h1');
  assert.equal(pickFocusTarget(node('old', false), () => node('stale', false), () => heading), heading);
  assert.equal(pickFocusTarget(null, () => null, () => heading), heading);
});

test('returns null rather than a detached element when nothing is focusable', () => {
  assert.equal(pickFocusTarget(node('old', false), () => null, () => node('h1', false)), null);
});
