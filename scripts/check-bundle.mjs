import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
const initial = new Set();
function visit(key) {
  if (initial.has(key)) return;
  initial.add(key);
  for (const dependency of manifest[key]?.imports ?? []) visit(dependency);
}
for (const [key, file] of Object.entries(manifest)) if (file.isEntry) visit(key);
if (!initial.size) throw new Error('Production entry not found');
const pdf = Object.entries(manifest).find(([, file]) => file.name === 'pdfService');
if (!pdf || !pdf[1].isDynamicEntry || initial.has(pdf[0])) throw new Error('PDF is not lazily loaded');
const forbidden = /jspdf|html2canvas|autotable|qrcode|purify|pdfService/i;
for (const key of initial) if (forbidden.test(key) || forbidden.test(manifest[key].file) || forbidden.test(manifest[key].name ?? '')) throw new Error(`Initial/login graph requests PDF module: ${key}`);
const pdfGraph = new Set();
(function walk(key) { if (pdfGraph.has(key) || initial.has(key)) return; pdfGraph.add(key); for (const d of manifest[key]?.imports ?? []) walk(d); })(pdf[0]);
const pdfSize = [...pdfGraph].map(key => gzipSync(readFileSync('dist/' + manifest[key].file)).length).reduce((a, b) => a + b, 0);
console.log(`PDF export chunks (prefetched in editor): ${(pdfSize / 1024).toFixed(1)} KiB gzip across ${pdfGraph.size} files.`);
const size = [...initial].map(key => gzipSync(readFileSync('dist/' + manifest[key].file)).length).reduce((a, b) => a + b, 0);
const budget = 250 * 1024;
console.log(`Initial JavaScript: ${(size / 1024).toFixed(1)} KiB gzip, budget: ${budget / 1024} KiB; PDF separate.`);
if (size > budget) throw new Error('Initial JavaScript budget exceeded');
// Storage signing and its credentials are server only (api/): nothing of them may reach the client (#61).
const serverOnly = /@aws-sdk|@smithy|aws4_request|AWS4-HMAC|AWS_SECRET_ACCESS_KEY|MAINTENANCE_DATABASE_URL/;
for (const key of Object.keys(manifest)) if (/@aws-sdk|@smithy|api\/_lib/.test(key)) throw new Error(`Server-only module in the client bundle: ${key}`);
for (const file of readdirSync('dist', { recursive: true }).map(String).filter(name => name.endsWith('.js'))) {
  if (serverOnly.test(readFileSync('dist/' + file, 'utf8'))) throw new Error(`Server-only storage code in the client bundle: ${file}`);
}
console.log('No storage SDK or server credentials in the client bundle.');
