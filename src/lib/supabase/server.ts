import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { supabaseEnv } from './env';

/** Supabase client for server components, route handlers and server actions. */
export async function createClient() {
  const env = supabaseEnv();
  if (!env) throw new Error('Supabase is not configured');
  const store = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a server component, which cannot set cookies.
          // The proxy refreshes the session on every request, so this is safe to skip.
        }
      },
    },
  });
}
