import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getPublicEnv } from './env';

let cachedClient: SupabaseClient | null | undefined;

/**
 * Returns a singleton Supabase browser client configured with the PUBLIC anon key only.
 * Returns null when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not yet configured.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient !== undefined) {
    return cachedClient;
  }

  const { supabaseUrl, supabaseAnonKey, isSupabaseConfigured } = getPublicEnv();
  if (!isSupabaseConfigured) {
    cachedClient = null;
    return null;
  }

  cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });

  return cachedClient;
}
