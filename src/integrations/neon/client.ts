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
