// Captures the 0.0.3 golden fingerprints. Run ONLY with the renderer the goldens must protect:
//   node --experimental-transform-types tests/helpers/capturePdfGolden.mjs
import { writeFileSync } from 'node:fs';
import { GOLDEN_003 } from '../fixtures/pdf-golden-003.mjs';
import { disposePdfHarness } from './pdfContent.mjs';
import { pdfFingerprint } from './pdfFingerprint.mjs';

const out = {};
for (const [name, fixture] of Object.entries(GOLDEN_003)) {
  const a = await pdfFingerprint(fixture);
  const b = await pdfFingerprint(fixture);
  if (a !== b) throw new Error(`non-deterministic PDF for ${name}`);
  out[name] = a;
}
writeFileSync(new URL('../fixtures/pdf-golden-003.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
await disposePdfHarness();
console.log(out);
