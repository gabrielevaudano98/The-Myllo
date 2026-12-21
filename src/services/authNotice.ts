// Client side of the "password changed" email (#7): see api/auth-notice.js.
const NOTICE = /^[A-Za-z0-9_-]{40,2000}$/;
const TIMEOUT_MS = 2000;

/** Sealed notice carried by the recovery link; null when absent or malformed. */
export function readResetNotice(search: string): string | null {
  const value = new URLSearchParams(search).get('notice');
  return value && NOTICE.test(value) ? value : null;
}

/** Call only after the password was actually changed. Never throws, waits at most 2 s. */
export async function notifyPasswordChanged(notice: string | null): Promise<void> {
  if (!notice) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Stop waiting without aborting: keepalive lets the request finish after navigation.
    await Promise.race([
      fetch('/api/auth-notice', {
        method: 'POST', keepalive: true, credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notice }),
      }),
      new Promise(resolve => { timer = setTimeout(resolve, TIMEOUT_MS); }),
    ]);
  } catch {
    // The notification is best effort: the password change already succeeded.
  } finally {
    clearTimeout(timer);
  }
}
