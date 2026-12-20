// Auth adapter (#37, docs/adr/0001): the single door from the UI (pages, components, hooks,
// contexts) to Neon Auth. The UI never imports `integrations/neon` directly; ESLint enforces it.
import { dataApi, neonAuth } from '../integrations/neon/client';

/** Native Neon Auth (Better Auth) client: sign-in flows, sessions, linked accounts. */
export const authClient = neonAuth;

/** Bearer token of the current session for `api/*` calls; null without a session. Rejects on SDK errors. */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await dataApi.auth.getSession();
  return data?.session?.access_token ?? null;
}

/** Auth-state events (e.g. SIGNED_OUT from another tab) from the Data API session cache. */
export type AuthChangeEvent = Parameters<Parameters<typeof dataApi.auth.onAuthStateChange>[0]>[0];
export const onAuthStateChange = (callback: (event: AuthChangeEvent) => void) =>
  dataApi.auth.onAuthStateChange(callback);
