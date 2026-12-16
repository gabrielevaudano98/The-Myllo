// This file centralizes the supabase client creation.
// It now prefers VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY injected at build/runtime.
// A fallback to the existing values is retained for dev convenience, but a console warning
// reminds maintainers to use environment variables in production.

import { createClient } from '@supabase/supabase-js';

const ENV_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ENV_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Fallback values (previously committed). Keep for local dev only.
// IMPORTANT: Do not commit service_role keys anywhere. Use env vars for production.
const FALLBACK_URL = "https://offgeiwncnolzprwlbvz.supabase.co";
const FALLBACK_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9mZmdlaXduY25vbHpwcndsYnZ6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjUyMDUyOTcsImV4cCI6MjA4MDc4MTI5N30.Ji3XD6m8-9htxGyZwUHNp4WNFjfsJbzaTOxnVx1Ei2Y";

const SUPABASE_URL = ENV_URL || FALLBACK_URL;
const SUPABASE_KEY = ENV_KEY || FALLBACK_KEY;

if (!ENV_URL || !ENV_KEY) {
  // Non-blocking warning for maintainers — using env variables is recommended.
  // This helps prevent accidental commits of higher-privilege keys.
  // In production CI/CD, set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
  // Do NOT put service_role keys into these variables.
  // See README / deployment docs for secure secrets handling.
  // eslint-disable-next-line no-console
  console.warn('[supabase] Using fallback Supabase config. For security, set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);