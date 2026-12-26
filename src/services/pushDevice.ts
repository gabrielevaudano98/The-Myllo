// Notifications on this device: permission, subscription of the browser and its copy on the server (migration 0018).
// The choice belongs to the person and to the device, so it is kept here and never in the settings of the impresa.
import { dataApi } from '../integrations/neon/client';
import { PUSH_OWNER_KEY as OWNER_KEY } from './pushOwner';
import { isIos, isNativeShell, isStandalone } from './pwa';

export type PushState =
  /** Not switched on for Myllo yet, or the server does not know about it. */
  | 'unavailable'
  /** The app from the store: it needs its own kind of notifications. */
  | 'native'
  /** iPhone and iPad allow them only to an app added to the Home Screen. */
  | 'needs-install'
  | 'unsupported'
  /** Refused in the browser: only its settings can change it. */
  | 'blocked'
  | 'off'
  | 'on';

const publicKey = () => import.meta.env.VITE_PUSH_PUBLIC_KEY || '';

const owner = (): string | null => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
const setOwner = (userId: string | null) => {
  try { if (userId) localStorage.setItem(OWNER_KEY, userId); else localStorage.removeItem(OWNER_KEY); } catch { /* storage unavailable */ }
};

export function pushState(userId: string): PushState {
  if (isNativeShell()) return 'native';
  if (!publicKey()) return 'unavailable';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && owner() === userId ? 'on' : 'off';
}

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const base64url = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class PushError extends Error {}
/** What to tell the person; anything else is a general failure. */
export const pushErrorText = (error: unknown) => error instanceof PushError ? error.message : 'Non riesco ad attivare le notifiche. Controlla la connessione e riprova.';

async function worker(): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new PushError('L’app non è ancora pronta per le notifiche. Ricarica la pagina e riprova.')), 8000); });
  try { return await Promise.race([navigator.serviceWorker.ready, late]); } finally { clearTimeout(timer); }
}

/** The subscription of this browser with the current key, made again when the key has changed. */
async function subscribe(): Promise<PushSubscription> {
  const { pushManager } = await worker();
  const existing = await pushManager.getSubscription();
  const key = existing?.options.applicationServerKey;
  if (existing && key && base64url(key) === publicKey()) return existing;
  await existing?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey()) });
}

async function register(userId: string) {
  const subscription = await subscribe();
  const p256dh = subscription.getKey('p256dh');
  const auth = subscription.getKey('auth');
  if (!p256dh || !auth) throw new PushError('Questo browser non permette notifiche protette.');
  const { error } = await dataApi.rpc('myllo_push_save', { p_endpoint: subscription.endpoint, p_p256dh: base64url(p256dh), p_auth: base64url(auth) });
  if (error) {
    if (error.code === 'PGRST202') throw new PushError('Le notifiche non sono ancora disponibili. Riprova più avanti.');
    if (error.code === '23514') throw new PushError('Questo browser non è tra quelli supportati per le notifiche. Prova con Chrome, Edge, Firefox o Safari.');
    throw error;
  }
  setOwner(userId);
}

/** Call it from a tap: browsers ask for the permission only then. */
export async function enablePush(userId: string): Promise<PushState> {
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission === 'granted') await register(userId);
  return pushState(userId);
}

/** Turns this device off. The browser stops first, so nothing arrives even if the server does not answer. */
export async function disablePush(): Promise<void> {
  if (!owner() || !('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  setOwner(null);
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await dataApi.rpc('myllo_push_remove', { p_endpoint: endpoint });
}

/** At every start: browsers may renew a subscription on their own, and a device may have changed hands. */
export async function refreshPush(userId: string): Promise<void> {
  if (!owner()) return;
  if (owner() !== userId) return disablePush();
  if (pushState(userId) === 'on') await register(userId);
}

/** A sample shown by the device itself: proves the permission and the settings of the phone. */
export async function samplePush(): Promise<void> {
  const registration = await worker();
  await registration.showNotification('Le notifiche funzionano', { body: 'Così ti avviso quando hai qualcosa da fare.', icon: '/assets/notification-icon.png', badge: '/assets/notification-badge.png', lang: 'it', tag: 'sample', data: { url: '/#/impostazioni/notifiche' } });
}
