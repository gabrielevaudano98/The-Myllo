// Prepares the switch from Content-Security-Policy-Report-Only to an enforcing policy (#49).
// Dry run by default: prints what would change. `--apply` rewrites vercel.json. Run it ONLY after the
// preview verification in docs/RUNBOOK-OBSERVABILITY.md ("CSP: rollout"); it is a manual step for the owner.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REPORT_ONLY = 'Content-Security-Policy-Report-Only';
export const ENFORCING = 'Content-Security-Policy';

/** Returns a copy of the Vercel config with the CSP enforced (idempotent). Throws if no CSP header exists. */
export function enforce(config) {
  const next = structuredClone(config);
  let found = false;
  for (const rule of next.headers ?? []) {
    rule.headers = rule.headers.map(header => {
      if (header.key !== REPORT_ONLY && header.key !== ENFORCING) return header;
      found = true;
      const directives = header.value.split(';').map(part => part.trim()).filter(Boolean);
      if (!directives.includes('upgrade-insecure-requests')) directives.push('upgrade-insecure-requests');
      return { key: ENFORCING, value: directives.join('; ') };
    });
  }
  if (!found) throw new Error('No Content-Security-Policy header in vercel.json');
  return next;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = new URL('../vercel.json', import.meta.url);
  const current = JSON.parse(readFileSync(file, 'utf8'));
  const next = enforce(current);
  if (process.argv.includes('--apply')) {
    writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
    console.log('vercel.json now enforces the CSP. Run npm test, then deploy a preview and re-check the console for violations.');
  } else {
    const header = next.headers.flatMap(rule => rule.headers).find(item => item.key === ENFORCING);
    console.log('Dry run. The enforcing header would be:\n' + header.key + ': ' + header.value + '\nPass --apply to write vercel.json.');
  }
}
