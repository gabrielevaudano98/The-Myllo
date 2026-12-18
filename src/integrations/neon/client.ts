import { createAuthClient } from '@neon/neon-js/auth';
import { createClient } from '@neon/neon-js/supabase';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL as string | undefined;
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL as string | undefined;

if (!authUrl || !dataApiUrl) {
  throw new Error('Neon is not configured. Set VITE_NEON_AUTH_URL and VITE_NEON_DATA_API_URL.');
}

export const supabase = createClient({
  auth: { url: authUrl },
  dataApi: { url: dataApiUrl },
});

// Use the native API for email OTP, magic links and social callbacks.
// Both adapters use the same Neon endpoint and SDK session cache.
export const neonAuth = createAuthClient(authUrl);
