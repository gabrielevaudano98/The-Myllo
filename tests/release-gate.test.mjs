import test from 'node:test';
import assert from 'node:assert/strict';
import { REQUIRED_CHECKS, evaluateIssues, evaluateEvidence, checkVersion, gateResult, renderReport } from '../scripts/release-gate.mjs';

const issue = (number, title, state = 'open', extra = {}) => ({ number, title, state, ...extra });

function fullEvidence(overrides = {}) {
  return {
    schemaVersion: 1,
    version: '0.0.3',
    testedBuild: 'abc1234',
    checks: REQUIRED_CHECKS.map(c => ({ id: c.id, kind: c.kind, status: 'passed', evidence: 'https://example.test/' + c.id, date: '2026-12-20' })),
    ...overrides,
  };
}

test('evaluateIssues detects P0 and core P1, ignoring PRs, #48 and #75', () => {
  const list = [
    issue(10, '[P0] Rotto'),
    issue(36, '[P1] Design core'),
    issue(12, '[P1] Non core'),
    issue(13, 'Altro'),
    issue(14, '[P0] PR', 'open', { pull_request: {} }),
    issue(48, '[P0] Gate'),
    issue(75, '[P0] Master'),
    issue(15, '[P0] Chiusa', 'closed'),
  ];
  const r = evaluateIssues(list, { gateIssue: 48, masterIssue: 75 });
  assert.deepEqual(r.blocking.map(i => i.number), [10, 36]);
  assert.deepEqual(r.openOther.map(i => i.number), [12, 13]);
  assert.equal(r.closed, 1);
});

test('evaluateIssues honours a custom coreP1 list', () => {
  const r = evaluateIssues([issue(36, '[P1] x'), issue(99, '[P1] y')], { coreP1: [99] });
  assert.deepEqual(r.blocking.map(i => i.number), [99]);
});

test('evaluateEvidence distinguishes planned, missing evidence, missing build and full pass', () => {
  assert.equal(evaluateEvidence(undefined).missing.length, REQUIRED_CHECKS.length);
  assert.equal(evaluateEvidence({}).missing[0].reason, 'assente');

  const reasonOf = (evidence, id) => evaluateEvidence(evidence).missing.find(m => m.id === id)?.reason;
  const base = fullEvidence();
  const patch = (id, change) => ({ ...base, checks: base.checks.map(c => (c.id === id ? { ...c, ...change } : c)) });

  assert.equal(reasonOf(patch('auth-smoke-002', { status: 'planned', evidence: null, date: null }), 'auth-smoke-002'), 'previsto, non eseguito');
  assert.equal(reasonOf(patch('auth-smoke-002', { status: 'failed' }), 'auth-smoke-002'), 'fallito');
  assert.equal(reasonOf(patch('automated-suite', { evidence: '' }), 'automated-suite'), 'manca evidenza');
  assert.equal(reasonOf({ ...base, testedBuild: null }, 'regression-matrix-staging') !== undefined, true);
  // automated checks do not need a tested build
  assert.equal(reasonOf({ ...base, testedBuild: null }, 'release-notes'), undefined);

  const ok = evaluateEvidence(base);
  assert.equal(ok.missing.length, 0);
  assert.equal(ok.satisfied.length, REQUIRED_CHECKS.length);
});

test('checkVersion flags mismatches', () => {
  assert.equal(checkVersion('0.0.3').ok, true);
  assert.equal(checkVersion('0.0.2').ok, false);
  assert.equal(checkVersion('1.0.0', '1.0.0').ok, true);
});

test('gateResult passes only when everything is satisfied', () => {
  const issues = [issue(48, '[P0] Gate'), issue(20, 'Altro')];
  const pass = gateResult({ issues, evidence: fullEvidence(), pkgVersion: '0.0.3' });
  assert.equal(pass.passed, true);
  assert.equal(gateResult({ issues, evidence: fullEvidence(), pkgVersion: '0.0.2' }).passed, false);
  assert.equal(gateResult({ issues: [issue(1, '[P0] x')], evidence: fullEvidence(), pkgVersion: '0.0.3' }).passed, false);
  assert.equal(gateResult({ issues, evidence: null, pkgVersion: '0.0.3' }).passed, false);
});

test('renderReport contains the Italian outcome strings and sections', () => {
  const pass = renderReport(gateResult({ issues: [], evidence: fullEvidence(), pkgVersion: '0.0.3' }));
  assert.match(pass, /GATE SUPERATO/);
  assert.doesNotMatch(pass, /GATE NON SUPERATO/);
  const fail = renderReport(gateResult({ issues: [issue(1, '[P0] x')], evidence: {}, pkgVersion: '0.0.2' }));
  assert.match(fail, /GATE NON SUPERATO/);
  for (const s of ['## Versione', '## Issue bloccanti', '## Evidenze', '## Esito', '| id | tipo | stato | motivo |']) assert.ok(fail.includes(s), s);
});

test('a deferred staging check needs a follow-up issue, a decision and a date', async () => {
  const { evaluateEvidence, REQUIRED_CHECKS } = await import('../scripts/release-gate.mjs');
  const base = REQUIRED_CHECKS.map(c => ({ id: c.id, status: 'passed', evidence: 'x', date: '2026-12-21' }));
  const withDeferred = extra => ({ testedBuild: 'abc', checks: base.map(c => c.id === 'design-gate-36' ? { id: c.id, status: 'deferred', ...extra } : c) });
  const ok = evaluateEvidence(withDeferred({ deferredTo: '#186', decision: 'owner', date: '2026-12-21' }));
  assert.equal(ok.missing.length, 0);
  assert.deepEqual(ok.deferred, [{ id: 'design-gate-36', to: '#186' }]);
  assert.equal(evaluateEvidence(withDeferred({ decision: 'owner', date: '2026-12-21' })).missing[0].reason, 'rinvio senza issue');
  assert.equal(evaluateEvidence(withDeferred({ deferredTo: '#186', date: '2026-12-21' })).missing[0].reason, 'rinvio senza decisione');
  assert.equal(evaluateEvidence(withDeferred({ deferredTo: '#186', decision: 'owner' })).missing[0].reason, 'manca data');
});
