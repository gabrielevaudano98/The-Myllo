// Flat ESLint config (#35). Strict where it protects correctness and the
// architecture (docs/adr/0001), 'warn' for legacy noise so CI is green today and
// the warnings can be burned down incrementally (#37). Do not raise a warning to
// error without clearing it first.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

const ui = ['**/pages/**', '**/pages', '**/services/**', '**/services', '**/hooks/**', '**/contexts/**'];
const adapters = ['**/integrations/**', '**/integrations'];

export default tseslint.config(
  { ignores: ['dist/**', 'perf-dist/**', 'perf-results/**', 'node_modules/**', 'android/**', 'ios/**', 'public/**', 'playwright-report*/**', 'test-results*/**', 'tests/**', '**/*.d.ts', 'pw.*.config.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-useless-escape': 'warn',
      'no-useless-assignment': 'warn',
      'no-control-regex': 'warn',
      'no-case-declarations': 'warn',
      'no-prototype-builtins': 'warn',
      'preserve-caught-error': 'warn',
    },
  },
  // Architecture boundaries (docs/adr/0001-layered-architecture.md).
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['react', 'react-dom', 'react-dom/*', 'react/*', 'lucide-react', 'react-hot-toast'], message: 'src/domain is pure: no React or UI libraries.' },
          { group: ['**/components/**', '**/components', '**/pages/**', '**/hooks/**', '**/contexts/**', '**/navigation/**', '**/integrations/**'], message: 'src/domain must not depend on UI, hooks or adapters.' },
          { group: ['**/services/*', '**/services/*/**', '!**/services/preferences*'], message: 'src/domain must not import services (side effects). Pass data in.' },
        ],
      }],
    },
  },
  {
    // UI never talks to a concrete adapter: go through src/services (db, auth, offline…), #37.
    files: ['index.tsx', 'src/App.tsx', 'src/pages/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}', 'src/contexts/**/*.{ts,tsx}', 'src/navigation/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: adapters, message: 'UI must not import integrations/* directly: use an adapter in src/services (docs/adr/0001).' }],
      }],
    },
  },
  {
    files: ['components/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: [...ui, ...adapters], message: 'UI primitives must not import pages, services, hooks, contexts or adapters (docs/adr/0003).' }],
      }],
    },
  },
  {
    files: ['src/services/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['**/pages/**', '**/components/**', '**/components', 'react-dom', 'react-hot-toast'], message: 'Services must not import UI.' }],
      }],
    },
  },
  // Known legacy debt, tracked in docs/adr/0001 and #37. Remove these blocks as each is fixed.
  {
    // translation.ts raises toasts directly (legacy debt: move them to the caller). It keeps
    // every other services boundary as an error; only react-hot-toast is allowed here.
    files: ['src/services/translation.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['**/pages/**', '**/components/**', '**/components', 'react-dom'], message: 'Services must not import UI.' }],
      }],
    },
  },
);
