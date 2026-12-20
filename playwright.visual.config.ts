import { defineConfig } from '@playwright/test';

// Pixel regression suite: `npm run test:visual`. Kept apart from `npm run test:browser`
// so functional CI never depends on font rasterisation. Baselines live next to the spec in
// tests/visual-regression/*-snapshots/ and are named per project and platform by Playwright.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
export default defineConfig({
  testDir: './tests/visual-regression',
  timeout: 45_000,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-visual' }]],
  outputDir: 'test-results-visual',
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.004, animations: 'disabled', caret: 'hide' } },
  use: {
    baseURL: 'http://127.0.0.1:4180',
    browserName: 'chromium',
    locale: 'it-IT',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
    launchOptions: executablePath ? { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {},
    trace: 'off',
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4180 --strictPort',
    url: 'http://127.0.0.1:4180/tests/visual/regression.html',
    reuseExistingServer: false,
    env: {
      VITE_NEON_AUTH_URL: 'https://auth.example.invalid',
      VITE_NEON_DATA_API_URL: 'https://data.example.invalid/rest/v1',
    },
  },
});
