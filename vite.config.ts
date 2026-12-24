import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import dyadComponentTagger from '@dyad-sh/react-vite-component-tagger';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const commit = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7);

export default defineConfig(({ command }) => ({
  plugins: [...(command === 'serve' ? [dyadComponentTagger()] : []), react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  build: {
    rollupOptions: {
      // Two pages: the app, and the customer page (#57, /c/#token) with its own small bundle.
      // scripts/build-sw.mjs precaches only index.html's graph, never client.html.
      input: {
        main: 'index.html',
        client: 'client.html',
      },
      // #58 C2: tiny shared chunks cost a request each (a round trip on a slow network, and a
      // connection slot on HTTP/1.1): merge the ones under 10 kB into a chunk that needs them anyway.
      output: { experimentalMinChunkSize: 10_000 },
    },
  },
}));
