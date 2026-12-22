import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ISSUES_004, REQUIRED_CHECKS, REQUIRED_CHECKS_004, evaluateCriteria, gateResult, renderReport, resolveVersion,
} from '../scripts/release-gate.mjs';

const date = '2026-12-22';
const passed = id => ({ id, status: 'passed', evidence: 'tests/x.test.mjs @ abc1234', date });
const full = () => ({
  testedBuild: 'abc1234',
  checks: REQUIRED_CHECKS_004.map(c => passed(c.id)),
  issues: ISSUES_004.map(number => ({ number, criteria: [passed('C1')] })),
});

test('version argument wins, package.json is the default, unknown versions are refused', () => {
  assert.equal(resolveVersion([], '0.0.3'), '0.0.3');
  assert.equal(resolveVersion(['0.0.4'], '0.0.3'), '0.0.4');
  assert.equal(resolveVersion(['--offline', '/tmp/issues.json', '0.0.4'], '0.0.3'), '0.0.4');
  assert.throws(() => resolveVersion(['0.0.9'], '0.0.3'), /Versione senza gate/);
});

test('0.0.4 needs version, checks, every criterion and no open P0 or P1', () => {
  const run = (over = {}) => gateResult({ release: '0.0.4', evidence: full(), pkgVersion: '0.0.4', ...over });
  assert.equal(run().passed, true);
  assert.equal(run({ pkgVersion: '0.0.3' }).passed, false);
  assert.equal(run({ issues: [{ number: 53, title: '[P1] Listino', state: 'open' }] }).passed, false);
  assert.equal(run({ issues: [{ number: 68, title: '[P1] Gate', state: 'open' }] }).passed, true);
  const pending = full();
  pending.issues[0].criteria.push({ id: 'C2', status: 'pending-owner' });
  assert.equal(run({ evidence: pending }).passed, false);
  assert.match(renderReport(run({ evidence: pending })), /# Myllo · Gate release 0\.0\.4[\s\S]*#52 C2: in attesa del proprietario/);
});

test('criteria: deferred needs target, decision and date; a missing issue is reported', () => {
  const one = criterion => evaluateCriteria({ issues: [{ number: 62, criteria: [{ id: 'C1', ...criterion }] }] }, [62]);
  assert.equal(one({ status: 'deferred', deferredTo: '0.0.5', decision: 'perimetro ridotto', date }).missing.length, 0);
  assert.equal(one({ status: 'deferred', decision: 'x', date }).missing[0].reason, 'rinvio senza destinazione');
  assert.equal(one({ status: 'passed', date }).missing[0].reason, 'manca evidenza');
  assert.equal(one({ status: 'planned' }).counts.open, 1);
  assert.equal(evaluateCriteria({}, [62]).missing[0].reason, 'assente');
});

test('the recorded 0.0.4 evidence is well formed and the 0.0.3 one still opens its gate', () => {
  const read = name => JSON.parse(readFileSync(new URL(`../docs/release-evidence/${name}.json`, import.meta.url), 'utf8'));
  const criteria = evaluateCriteria(read('0.0.4'), ISSUES_004);
  assert.deepEqual(criteria.missing.filter(m => !['in attesa del proprietario', 'previsto, non eseguito'].includes(m.reason)), []);
  assert.deepEqual(REQUIRED_CHECKS_004.filter(c => !read('0.0.4').checks.some(x => x.id === c.id)), []);
  const old = gateResult({ evidence: read('0.0.3'), pkgVersion: '0.0.3' });
  assert.equal(old.passed, true);
  assert.equal(old.evidence.deferred.length, 4);
  assert.equal(old.evidence.satisfied.length + old.evidence.deferred.length, REQUIRED_CHECKS.length);
});
