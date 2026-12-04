import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Cliente com a chave secreta do Supabase. Só no servidor, depois de checar quem chama. */
export function serviceDatabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
