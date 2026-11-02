import Link from 'next/link';
import { AuthCard } from '@/components/AuthCard';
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
      <AuthCard
        title="Sign in to Sangam"
        lede="Sign-in is not switched on yet, because no Supabase project is connected to this copy of Sangam."
        foot={<Link href="/">Back to the front page</Link>}
      >
        <Link className="button large" href="/demo">
          Open the demo instead
        </Link>
      </AuthCard>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect(next);

  return (
    <AuthCard
      title="Sign in to Sangam"
      lede="Use any Google account. Google confirms who you are and sends you straight back here."
      foot={
        <>
          New to Sangam? <Link href="/demo">Look around the demo first</Link>.
        </>
      }
    >
      {params.error && (
        <p className="formError" role="alert">
          Sign-in did not complete. Please try again.
        </p>
      )}
      <GoogleButton next={next} />
      <p className="authSmall">Sangam only reads your name and email address from Google, to show who you are to your team.</p>
    </AuthCard>
  );
}
