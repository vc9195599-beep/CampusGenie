/**
 * Client-side environment configuration.
 * Only public Supabase variables are permitted here.
 * Gemini API keys and Supabase service-role keys MUST remain server-side in Edge Function secrets.
 */
export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  isSupabaseConfigured: boolean;
}

export function getPublicEnv(): PublicEnv {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

  return {
    supabaseUrl,
    supabaseAnonKey,
    isSupabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
  };
}
