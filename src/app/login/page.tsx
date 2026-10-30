import Link from 'next/link';
import { redirect } from 'next/navigation';
import { safeNext } from '@/lib/safeNext';
import { supabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import { GoogleButton } from './GoogleButton';

export const metadata = { title: 'Sign in, Sangam' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const params = await searchParams;
  const next = safeNext(params.next);

  if (!supabaseEnv()) {
    return (
      <main className="landing">
        <h1>Sign in</h1>
        <p>Sign-in is not switched on yet because no Supabase project is connected.</p>
        <div className="buttonRow">
          <Link className="button" href="/demo">
            Open the demo instead
          </Link>
        </div>
      </main>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect(next);

  return (
    <main className="landing">
      <h1>Sign in</h1>
      <p>Use any Google account. You will be sent back here once Google confirms who you are.</p>
      {params.error && <p className="errorText">Sign-in did not complete. Please try again.</p>}
      <div className="buttonRow">
        <GoogleButton next={next} />
      </div>
    </main>
  );
}
