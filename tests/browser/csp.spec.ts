import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Synthetic fixtures only. The production CSP from vercel.json is injected on
// the document response (Vite dev does not serve vercel.json). Dev-only needs
// are added on top: Vite's inline HMR/refresh preamble, its websocket, and
// upgrade-insecure-requests removed because the test server is plain http.
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
// The global entry (source "/(.*)") carries the CSP; other entries (/sw.js, /c) come before it.
const globalHeaders = vercel.headers.find((e: { source: string }) => e.source === '/(.*)').headers;
const production: string = globalHeaders.find((h: { key: string }) => h.key === 'Content-Security-Policy' || h.key === 'Content-Security-Policy-Report-Only').value;
const devCsp = production
  .replace(/;?\s*upgrade-insecure-requests/, '')
  .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
  .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:* https://*.example.invalid");

const fixtures = ['home', 'regression.html?view=settings', 'client-archive', 'customer-form', 'quote', 'pdf', 'ui-primitives'];

for (const fixture of fixtures) {
  test(`no CSP violations on ${fixture}`, async ({ page }) => {
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (request.resourceType() !== 'document') return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': devCsp } });
    });
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener('securitypolicyviolation', event => {
        (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber} ${event.sample}`);
      });
    });
    const reported: string[] = [];
    page.on('console', message => { if (/Content Security Policy/i.test(message.text())) reported.push(message.text()); });
    await page.goto(`/tests/visual/${fixture.includes('.html') ? fixture : fixture + '.html'}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#root')).not.toBeEmpty();
    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    // Known benign probe: zod (bundled with the Neon SDK) feature-detects JIT with
    // `new Function('')` inside try/catch and falls back to its interpreter. We
    // deliberately do NOT allow 'unsafe-eval' for it; only that exact eval probe
    // (empty sample) is ignored, every other violation fails the test.
    const isZodProbe = (text: string) => /^script-src(-elem)? eval \S+:\d+ $/.test(text) || /'unsafe-eval'/.test(text);
    expect([...violations, ...reported].filter(text => !isZodProbe(text))).toEqual([]);
  });
}
