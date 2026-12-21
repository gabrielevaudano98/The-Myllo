import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'gabrielevaudano98/The-Myllo';
const milestoneNumber = 2;
const milestoneTitle = '0.0.3';
const evidencePath = new URL('../docs/release-evidence/0.0.3.json', import.meta.url);
const packagePath = new URL('../package.json', import.meta.url);

// Checks that must be passed (with evidence) before the release gate opens.
// The 5-user ICP usability test (docs/USABILITY-ICP-003.md) moved to 1.0.0 by decision of 21 Dec 2026.
export const REQUIRED_CHECKS = [
  { id: 'automated-suite', kind: 'automated', description: 'Suite automatica (test, lint, build) verde' },
  { id: 'regression-matrix-staging', kind: 'staging', description: 'Matrice di regressione eseguita su staging' },
  { id: 'mobile-desktop-36-41-51', kind: 'staging', description: 'Verifica mobile e desktop (#36, #41, #51)' },
  { id: 'auth-smoke-002', kind: 'staging', description: 'Smoke test di autenticazione (AUTH-002)' },
  { id: 'design-gate-36', kind: 'staging', description: 'Design gate approvato (#36)' },
  { id: 'release-notes', kind: 'automated', description: 'Note di rilascio pubblicate' },
  { id: 'rollback-plan', kind: 'automated', description: 'Piano di rollback documentato' },
];

const nonEmpty = value => typeof value === 'string' && value.trim() !== '';

export function evaluateIssues(issues, { gateIssue = 48, masterIssue = 75, coreP1 = [36, 51] } = {}) {
  const blocking = [];
  const openOther = [];
  let closed = 0;
  for (const issue of issues) {
    if (issue.pull_request) continue;
    if (issue.number === gateIssue || issue.number === masterIssue) continue;
    if (issue.state !== 'open') { closed++; continue; }
    const entry = { number: issue.number, title: issue.title };
    const title = String(issue.title ?? '');
    if (/^\[P0\]/i.test(title) || (/^\[P1\]/i.test(title) && coreP1.includes(issue.number))) blocking.push(entry);
    else openOther.push(entry);
  }
  return { blocking, openOther, closed };
}

export function evaluateEvidence(evidence) {
  const data = evidence && typeof evidence === 'object' ? evidence : {};
  const checks = Array.isArray(data.checks) ? data.checks : [];
  const satisfied = [];
  const missing = [];
  const deferred = [];
  for (const required of REQUIRED_CHECKS) {
    const check = checks.find(c => c && c.id === required.id);
    let reason = null;
    if (!check) reason = 'assente';
    else if (check.status === 'failed') reason = 'fallito';
    else if (check.status === 'planned') reason = 'previsto, non eseguito';
    else if (check.status === 'deferred') {
      // A manual check moved to a later milestone by an explicit owner decision:
      // it must name the follow-up issue, the decision and its date.
      if (!/^#\d+$/.test(String(check.deferredTo ?? ''))) reason = 'rinvio senza issue';
      else if (!nonEmpty(check.decision)) reason = 'rinvio senza decisione';
      else if (!nonEmpty(check.date)) reason = 'manca data';
      if (reason) missing.push({ id: required.id, reason });
      else deferred.push({ id: required.id, to: check.deferredTo });
      continue;
    }
    else if (check.status !== 'passed') reason = 'stato non valido';
    else if (!nonEmpty(check.evidence)) reason = 'manca evidenza';
    else if (!nonEmpty(check.date)) reason = 'manca data';
    else if ((required.kind === 'staging' || required.kind === 'usability') && !nonEmpty(data.testedBuild)) {
      reason = 'manca build testata';
    }
    if (reason) missing.push({ id: required.id, reason });
    else satisfied.push(required.id);
  }
  return { satisfied, missing, deferred };
}

export function checkVersion(pkgVersion, expected = '0.0.3') {
  return { ok: pkgVersion === expected, actual: pkgVersion ?? null, expected };
}

export function gateResult({ issues = [], evidence = null, pkgVersion, options = {} } = {}) {
  const issueResult = evaluateIssues(issues, options);
  const evidenceResult = evaluateEvidence(evidence);
  const version = checkVersion(pkgVersion);
  const passed = version.ok && issueResult.blocking.length === 0 && evidenceResult.missing.length === 0;
  return { passed, version, issues: issueResult, evidence: evidenceResult };
}

export function renderReport(result) {
  const lines = ['# Myllo · Gate release 0.0.3', '', '## Versione', ''];
  lines.push(result.version.ok
    ? 'package.json: ' + result.version.actual + ' (OK)'
    : 'package.json: ' + (result.version.actual ?? 'assente') + ', atteso ' + result.version.expected + ' (NON OK)');
  lines.push('', '## Issue bloccanti', '');
  if (!result.issues.blocking.length) lines.push('Nessuna issue bloccante aperta.');
  for (const issue of result.issues.blocking) lines.push('- #' + issue.number + ' ' + issue.title);
  lines.push('', 'Altre issue aperte: ' + result.issues.openOther.length + ' · chiuse: ' + result.issues.closed);
  lines.push('', '## Evidenze', '', '| id | tipo | stato | motivo |', '|---|---|---|---|');
  for (const check of REQUIRED_CHECKS) {
    const miss = result.evidence.missing.find(m => m.id === check.id);
    const later = (result.evidence.deferred ?? []).find(d => d.id === check.id);
    const state = miss ? 'non soddisfatto' : later ? 'rinviato' : 'soddisfatto';
    lines.push('| ' + [check.id, check.kind, state, miss ? miss.reason : later ? 'rinviato a ' + later.to : '-'].join(' | ') + ' |');
  }
  lines.push('', '## Esito', '', result.passed ? 'GATE SUPERATO' : 'GATE NON SUPERATO', '');
  return lines.join('\n');
}

async function request(path) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'myllo-release-gate' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  const response = await fetch('https://api.github.com/repos/' + repo + path, { headers, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('GitHub ha risposto HTTP ' + response.status + ' per ' + path);
  return response.json();
}

async function listIssues(number) {
  const issues = [];
  for (let page = 1; ; page++) {
    const data = await request('/issues?state=all&per_page=100&milestone=' + number + '&page=' + page);
    if (!Array.isArray(data)) throw new Error('Risposta issue non valida');
    issues.push(...data);
    if (data.length < 100) return issues;
  }
}

function readEvidence() {
  try { return JSON.parse(readFileSync(evidencePath, 'utf8')); } catch { return {}; }
}

async function main() {
  const offlineIndex = process.argv.indexOf('--offline');
  let issues;
  if (offlineIndex !== -1) {
    const file = process.argv[offlineIndex + 1];
    if (!file) throw new Error('--offline richiede il percorso di un file JSON');
    issues = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(issues)) throw new Error('Il file offline deve contenere un array di issue');
  } else {
    const meta = await request('/milestones/' + milestoneNumber);
    if (meta.title !== milestoneTitle) throw new Error('Milestone non corrispondente: ' + milestoneNumber);
    issues = await listIssues(milestoneNumber);
  }
  const pkgVersion = JSON.parse(readFileSync(packagePath, 'utf8')).version;
  const result = gateResult({ issues, evidence: readEvidence(), pkgVersion });
  process.stdout.write(renderReport(result));
  process.exitCode = result.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
