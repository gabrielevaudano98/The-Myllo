import { pathToFileURL } from 'node:url';
const repo = 'gabrielevaudano98/The-Myllo';
const milestones = [{ number: 1, title: '0.0.2' }, { number: 2, title: '0.0.3' }];

export function summarize(issues) {
  const relevant = issues.filter(issue => !issue.pull_request);
  const open = relevant.filter(issue => issue.state === 'open');
  const closed = relevant.filter(issue => issue.state === 'closed');
  const completed = closed.filter(issue => issue.state_reason === 'completed').length;
  return { total: relevant.length, open: open.length, critical: open.filter(issue => /^\[P0\]/i.test(issue.title)).length,
    completed, otherClosed: closed.length - completed };
}

async function request(path, raw = false) {
  const headers = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'myllo-release-progress' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  const response = await fetch('https://api.github.com/repos/' + repo + path, { headers, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + ' for ' + path);
  return response.json();
}

async function listIssues(number) {
  let issues = [];
  for (let page = 1; ; page++) {
    const data = await request('/issues?state=all&per_page=100&milestone=' + number + '&page=' + page);
    if (!Array.isArray(data)) throw new Error('Invalid issue response');
    issues.push(...data);
    if (data.length < 100) return issues;
  }
}

async function main() {
  const lines = ['# Myllo · Release progress', '', 'Live GitHub issue counts, not inferred from PRs.', '',
    '| Milestone | Open | Open P0 | Completed | Other closed | Total |', '|---|---:|---:|---:|---:|---:|'];
  for (const { number, title } of milestones) {
    const meta = await request('/milestones/' + number);
    if (meta.title !== title) throw new Error('Milestone identity mismatch: ' + number);
    const issueList = await listIssues(number);
    const s = summarize(issueList);
    lines.push('| ' + [title, s.open, s.critical, s.completed, s.otherClosed, s.total].join(' | ') + ' |');
  }
  lines.push('', '## Active reservations', '');
  try {
    const registry = await request('/contents/claims/registry.json?ref=coordination%2Fclaims', true);
    if (registry.schemaVersion !== 1 || !Array.isArray(registry.active)) throw new Error('Unknown registry schema');
    if (!registry.active.length) lines.push('No active leases.');
    for (const lease of registry.active) {
      // Only public coordination fields, never log arbitrary checkpoint or account information.
      const issues = Array.isArray(lease.issues) ? lease.issues.filter(Number.isInteger).map(n => '#' + n).join(', ') : '(invalid)';
      const id = String(lease.id).replace(/[^a-zA-Z0-9._-]/g, '?');
      const status = String(lease.state).replace(/[^a-zA-Z0-9_-]/g, '?');
      const stale = Number.isFinite(Date.parse(lease.reviewAfter)) && Date.parse(lease.reviewAfter) < Date.now();
      lines.push('- ' + id + ' · ' + (issues || 'merge lease') + ' · ' + status + (stale ? ' · needs coordinator review (not expired automatically)' : ''));
    }
  } catch (error) {
    lines.push('Registry unavailable; do not assume issues are free. ' + error.message);
  }
  lines.push('', 'Coordination hub: https://github.com/' + repo + '/issues/134', '');
  process.stdout.write(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
