// Lightweight secret scan (#35). Greps git-tracked text files for well-known key
// shapes. It is a tripwire, not a replacement for provider-side secret scanning.
// Allow a deliberate false positive with `secret-scan:ignore` on the same line.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RULES = [
  { id: 'resend-key', re: /\bre_[A-Za-z0-9]{20,}\b/ },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/ },
  { id: 'stripe-live-key', re: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/ },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/ },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: 'private-key-block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { id: 'db-url-with-password', re: /\bpostgres(?:ql)?:\/\/[^\s:@/'"]+:(?!\*+@)(?!password@)(?!pass@)(?!\$\{)[^\s@/'"]{6,}@(?!localhost|127\.0\.0\.1)[^\s'"]+/i },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b/ },
];

const SKIP = /(^|\/)(package-lock\.json|pnpm-lock\.yaml)$|\.(png|jpe?g|webp|gif|ico|pdf|woff2?|ttf|icns|jar|keystore)$|^docs\/(sync|ux)-evidence\//;

/** Returns [{ line, rule }] for one file's text. */
export function scanText(text) {
  const hits = [];
  text.split('\n').forEach((content, index) => {
    if (content.includes('secret-scan:ignore')) return;
    for (const rule of RULES) if (rule.re.test(content)) hits.push({ line: index + 1, rule: rule.id });
  });
  return hits;
}

export function scanFiles(files, read = file => readFileSync(file, 'utf8')) {
  const findings = [];
  for (const file of files) {
    if (SKIP.test(file)) continue;
    let text;
    try { text = read(file); } catch { continue; }
    if (text.length > 2_000_000) continue;
    if (text.includes('\0')) continue;
    // Synthetic JWT-shaped fixtures live in tests/ (e.g. logger redaction); other rules still apply there.
    for (const hit of scanText(text)) if (!(file.startsWith('tests/') && hit.rule === 'jwt')) findings.push({ file, ...hit });
  }
  return findings;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64e6 }).split('\0').filter(Boolean);
  const findings = scanFiles(files);
  // Never print the matched value, only where it is.
  for (const f of findings) console.error(`${f.file}:${f.line} possible secret (${f.rule})`);
  if (findings.length) { console.error(`${findings.length} possible secret(s) in tracked files.`); process.exit(1); }
  console.log(`Secret scan clean (${files.length} tracked files).`);
}
