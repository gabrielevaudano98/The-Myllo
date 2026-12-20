// Fallbacks keep modules importable outside Vite (Node tests, scripts) where the globals are not defined.
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
export const APP_COMMIT: string = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : '';

export function formatAppVersion(version: string, commit = ''): string {
  const label = version === 'dev' ? 'dev' : `v${version}`;
  return commit ? `${label} (${commit})` : label;
}

export const APP_VERSION_LABEL = formatAppVersion(APP_VERSION, APP_COMMIT);
