import { createAuthClient } from '@neon/neon-js/auth';
import { createClient as createDataApiClient } from '@neon/neon-js/supabase';
import { returningErrors } from './answers';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL as string | undefined;
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL as string | undefined;

if (!authUrl || !dataApiUrl) {
  throw new Error('Neon is not configured. Set VITE_NEON_AUTH_URL and VITE_NEON_DATA_API_URL.');
}

// Neon Data API client (PostgREST-compatible). Imported only by src/services adapters (db, archiveSnapshot,
// auth, translation). `@neon/neon-js/supabase` is the SDK's PostgREST-style entry point: Myllo has no
// Supabase backend or package. `createDataApiClient` is a local alias so that name never leaks into app code.
export const dataApi = createDataApiClient({
  auth: { url: authUrl },
  dataApi: { url: dataApiUrl },
});

// Use the native API for email OTP, magic links and social callbacks.
// Both adapters use the same Neon endpoint and SDK session cache.
export const neonAuth = returningErrors(createAuthClient(authUrl));
