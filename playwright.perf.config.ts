import { defineConfig } from '@playwright/test';

// Core Web Vitals baseline (#49): `npm run test:perf`. Kept apart from `npm run test:browser`
// because timings are environment-sensitive. Results are written to perf-results/baseline.json.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
export default defineConfig({
  testDir: './tests/perf',
  timeout: 120_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4181',
    browserName: 'chromium',
    locale: 'it-IT',
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    launchOptions: executablePath ? { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {},
  },
  // Production bundle of the fixture served by `vite preview`: dev-server timings (unbundled modules) are not representative.
  webServer: {
    command: 'npx vite build -c vite.perf.config.ts && npx vite preview -c vite.perf.config.ts --host 127.0.0.1 --port 4181 --strictPort',
    url: 'http://127.0.0.1:4181/tests/visual/perf-clients.html',
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      VITE_NEON_AUTH_URL: 'https://auth.example.invalid',
      VITE_NEON_DATA_API_URL: 'https://data.example.invalid/rest/v1',
    },
  },
});
