// Who switched notifications on in this browser. Apart from pushDevice, which is loaded only when it is needed.
export const PUSH_OWNER_KEY = 'myllo.push.user';

export function hasPushOwner(): boolean {
  try { return localStorage.getItem(PUSH_OWNER_KEY) !== null; } catch { return false; }
}
