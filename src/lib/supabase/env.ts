/**
 * Supabase connection settings, or null when they are not set, in which case
 * the app runs in demo mode only. The key is the project's public anon (or
 * publishable) key; it is safe in the browser because row-level security
 * decides what each signed-in person can read and write.
 */
export function supabaseEnv(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}
