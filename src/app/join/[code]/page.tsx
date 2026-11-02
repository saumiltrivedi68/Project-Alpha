import { redirect } from 'next/navigation';
import Link from 'next/link';
import { AuthCard } from '@/components/AuthCard';
import { inviteCodeFrom } from '@/lib/safeNext';
import { supabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import { confirmJoinAction } from '@/app/spaces/actions';

export const metadata = { title: 'Join a space, Sangam' };
export const dynamic = 'force-dynamic';

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const code = inviteCodeFrom((await params).code);
  const { error } = await searchParams;
  if (!supabaseEnv()) redirect('/login');

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/join/${code}`)}`);

  // Joining is a button, not something that happens on page load, so link previews and prefetching cannot add anyone.
  return (
    <AuthCard
      title="Join this space?"
      lede="You were invited with this link. You join as a member, and the coordinator places you in a team."
      foot={<Link href="/spaces">Not now, take me to my spaces</Link>}
    >
      {error && (
        <p className="formError" role="alert">
          That invite link did not work. Ask for a new one.
        </p>
      )}
      <form action={confirmJoinAction}>
        <input type="hidden" name="code" value={code} />
        <button type="submit" className="button large authGoogle">
          Join the space
        </button>
      </form>
    </AuthCard>
  );
}
