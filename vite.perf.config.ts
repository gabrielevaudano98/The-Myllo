import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production-style bundle of the perf fixture only (#49). Output: perf-dist/ (git-ignored).
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_COMMIT__: JSON.stringify('perf') },
  build: { outDir: 'perf-dist', emptyOutDir: true, rollupOptions: { input: resolve(import.meta.dirname, 'tests/visual/perf-clients.html') } },
});
