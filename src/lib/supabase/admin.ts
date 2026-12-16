import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Service-role Supabase client. SERVER ONLY.
 *
 * Bypasses Row Level Security, so it is used solely for:
 *   - reading/writing encrypted mailbox tokens (email_accounts)
 *   - the background email sync (which has no user session)
 * Never import this file from a client component, and never expose the key
 * with a NEXT_PUBLIC_ prefix.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured.');
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** True when everything needed to connect and use a mailbox is configured. */
export function hasMailConfig(): boolean {
  return (
    !!process.env.SUPABASE_SERVICE_ROLE_KEY &&
    !!process.env.TOKEN_ENCRYPTION_KEY &&
    !!process.env.GOOGLE_CLIENT_ID &&
    !!process.env.GOOGLE_CLIENT_SECRET &&
    !!process.env.APP_URL
  );
}
