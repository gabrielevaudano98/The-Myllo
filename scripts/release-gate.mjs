import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'gabrielevaudano98/The-Myllo';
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

export const REQUIRED_CHECKS_004 = [
  { id: 'automated-suite', kind: 'automated', description: 'Suite automatica verde (typecheck, lint, test, build, bundle, browser, regressioni visive)' },
  { id: 'e2e-icp-scenarios', kind: 'automated', description: 'Scenari ICP end-to-end nel browser' },
  { id: 'migrations-local', kind: 'automated', description: 'Migrazioni 0004-0012 sul PostgreSQL locale (test:migrations)' },
  { id: 'build-rollback-matrix', kind: 'automated', description: 'Matrice build e rollback (test:compat)' },
  { id: 'security-review', kind: 'automated', description: 'Revisione di sicurezza indipendente' },
  { id: 'release-notes', kind: 'automated', description: 'Note di rilascio pubblicate' },
  { id: 'rollback-plan', kind: 'automated', description: 'Piano di rollback documentato' },
  { id: 'neon-migrations', kind: 'owner', description: 'Migrazioni 0004-0012 provate su branch Neon con Data API e applicate con OK' },
  { id: 'provider-settings', kind: 'owner', description: 'Pannelli Neon, Vercel e Resend configurati' },
  { id: 'legal-fiscal-texts', kind: 'owner', description: 'Testi legali e fiscali approvati' },
  { id: 'devices-staging', kind: 'staging', description: 'Scenari su dispositivi reali e staging' },
  { id: 'restore-drill', kind: 'staging', description: 'Prova di ripristino con RPO/RTO misurati' },
  { id: 'version-bump', kind: 'owner', description: 'package.json a 0.0.4 e decisione sulla 0.0.3.1' },
  { id: 'owner-approval', kind: 'owner', description: 'Approvazione finale del proprietario' },
];

// Every issue of the milestone that must appear in the per-criterion matrix of the 0.0.4 evidence.
export const ISSUES_004 = [52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 184, 185, 186];

export const VERSIONS = {
  '0.0.3': { milestoneNumber: 2, gateIssue: 48, masterIssue: 75, coreP1: [36, 51], checks: REQUIRED_CHECKS },
  // In 0.0.4 every [P1] is core ("P1 - core release" in the issues).
  '0.0.4': { milestoneNumber: 3, gateIssue: 68, masterIssue: 76, coreP1: 'all', checks: REQUIRED_CHECKS_004, issues: ISSUES_004 },
};

export function resolveVersion(argv, pkgVersion) {
  const version = argv.find(a => /^\d+(\.\d+)+$/.test(a)) ?? pkgVersion;
  if (!Object.hasOwn(VERSIONS, version)) throw new Error('Versione senza gate: ' + version);
  return version;
}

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
    if (/^\[P0\]/i.test(title) || (/^\[P1\]/i.test(title) && (coreP1 === 'all' || coreP1.includes(issue.number)))) blocking.push(entry);
    else openOther.push(entry);
  }
  return { blocking, openOther, closed };
}

export function evaluateEvidence(evidence, requiredChecks = REQUIRED_CHECKS) {
  const data = evidence && typeof evidence === 'object' ? evidence : {};
  const checks = Array.isArray(data.checks) ? data.checks : [];
  const satisfied = [];
  const missing = [];
  const deferred = [];
  for (const required of requiredChecks) {
    const check = checks.find(c => c && c.id === required.id);
    let reason = null;
    if (!check) reason = 'assente';
    else if (check.status === 'failed') reason = 'fallito';
    else if (check.status === 'planned') reason = 'previsto, non eseguito';
    else if (check.status === 'pending-owner') reason = 'in attesa del proprietario';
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

// Per-issue acceptance criteria (0.0.4). A criterion deferred by the owner may point to an issue
// or to a later version; "pending-owner" and "planned" keep the gate closed.
export function evaluateCriteria(evidence, expected = []) {
  const issues = Array.isArray(evidence?.issues) ? evidence.issues : [];
  const counts = { passed: 0, 'pending-owner': 0, deferred: 0, open: 0 };
  const missing = [];
  const rows = [];
  for (const number of expected) {
    if (!issues.some(i => i?.number === number && Array.isArray(i.criteria) && i.criteria.length)) {
      missing.push({ id: '#' + number, reason: 'assente' });
    }
  }
  for (const issue of issues) {
    for (const criterion of Array.isArray(issue?.criteria) ? issue.criteria : []) {
      const id = '#' + issue.number + ' ' + criterion.id;
      let state = criterion.status;
      let reason = null;
      if (state === 'passed') {
        if (!nonEmpty(criterion.evidence)) reason = 'manca evidenza';
        else if (!nonEmpty(criterion.date)) reason = 'manca data';
      } else if (state === 'deferred') {
        if (!/^(#\d+|\d+(\.\d+)+)$/.test(String(criterion.deferredTo ?? ''))) reason = 'rinvio senza destinazione';
        else if (!nonEmpty(criterion.decision)) reason = 'rinvio senza decisione';
        else if (!nonEmpty(criterion.date)) reason = 'manca data';
      } else if (state === 'pending-owner') {
        reason = 'in attesa del proprietario';
        counts['pending-owner']++;
      } else if (state === 'planned') reason = 'previsto, non eseguito';
      else reason = state === 'failed' ? 'fallito' : 'stato non valido';
      if (!reason) counts[state]++;
      else {
        if (state !== 'pending-owner') { state = 'open'; counts.open++; }
        missing.push({ id, reason });
      }
      rows.push({ id, state, text: criterion.text ?? '' });
    }
  }
  return { counts, missing, rows };
}

export function checkVersion(pkgVersion, expected = '0.0.3') {
  return { ok: pkgVersion === expected, actual: pkgVersion ?? null, expected };
}

export function gateResult({ issues = [], evidence = null, pkgVersion, options = {}, release = '0.0.3' } = {}) {
  const config = VERSIONS[release];
  const issueResult = evaluateIssues(issues, { ...config, ...options });
  const evidenceResult = evaluateEvidence(evidence, config.checks);
  const version = checkVersion(pkgVersion, release);
  const criteria = config.issues ? evaluateCriteria(evidence, config.issues) : null;
  const passed = version.ok && issueResult.blocking.length === 0 && evidenceResult.missing.length === 0
    && (criteria?.missing.length ?? 0) === 0;
  return { passed, release, version, issues: issueResult, evidence: evidenceResult, criteria };
}

export function renderReport(result) {
  const release = result.release ?? '0.0.3';
  const lines = ['# Myllo · Gate release ' + release, '', '## Versione', ''];
  lines.push(result.version.ok
    ? 'package.json: ' + result.version.actual + ' (OK)'
    : 'package.json: ' + (result.version.actual ?? 'assente') + ', atteso ' + result.version.expected + ' (NON OK)');
  lines.push('', '## Issue bloccanti', '');
  if (!result.issues.blocking.length) lines.push('Nessuna issue bloccante aperta.');
  for (const issue of result.issues.blocking) lines.push('- #' + issue.number + ' ' + issue.title);
  lines.push('', 'Altre issue aperte: ' + result.issues.openOther.length + ' · chiuse: ' + result.issues.closed);
  lines.push('', '## Evidenze', '', '| id | tipo | stato | motivo |', '|---|---|---|---|');
  for (const check of VERSIONS[release].checks) {
    const miss = result.evidence.missing.find(m => m.id === check.id);
    const later = (result.evidence.deferred ?? []).find(d => d.id === check.id);
    const state = miss ? 'non soddisfatto' : later ? 'rinviato' : 'soddisfatto';
    lines.push('| ' + [check.id, check.kind, state, miss ? miss.reason : later ? 'rinviato a ' + later.to : '-'].join(' | ') + ' |');
  }
  if (result.criteria) {
    const { counts, missing } = result.criteria;
    lines.push('', '## Criteri per issue', '', 'Soddisfatti: ' + counts.passed + ' · rinviati: ' + counts.deferred
      + ' · in attesa del proprietario: ' + counts['pending-owner'] + ' · aperti: ' + counts.open, '');
    for (const miss of missing) lines.push('- ' + miss.id + ': ' + miss.reason);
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

function readEvidence(release) {
  const path = new URL('../docs/release-evidence/' + release + '.json', import.meta.url);
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; }
}

async function main() {
  const pkgVersion = JSON.parse(readFileSync(packagePath, 'utf8')).version;
  const args = process.argv.slice(2);
  const offlineIndex = process.argv.indexOf('--offline');
  const release = resolveVersion(args, pkgVersion);
  let issues;
  if (offlineIndex !== -1) {
    const file = process.argv[offlineIndex + 1];
    if (!file) throw new Error('--offline richiede il percorso di un file JSON');
    issues = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(issues)) throw new Error('Il file offline deve contenere un array di issue');
  } else {
    const { milestoneNumber } = VERSIONS[release];
    const meta = await request('/milestones/' + milestoneNumber);
    if (meta.title !== release) throw new Error('Milestone non corrispondente: ' + milestoneNumber);
    issues = await listIssues(milestoneNumber);
  }
  const result = gateResult({ issues, evidence: readEvidence(release), pkgVersion, release });
  process.stdout.write(renderReport(result));
  process.exitCode = result.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
