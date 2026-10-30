import Link from 'next/link';
import { PageTop } from '@/components/PageTop';
import { supabaseEnv } from '@/lib/supabase/env';

export default function Home() {
  const signInReady = supabaseEnv() !== null;
  return (
    <main className="page">
      <PageTop />
      <h1>Who owns what, what is stuck, and what to do next</h1>
      <p className="lede">
        Sangam keeps a fest or a group project in one place: a tree of every team, early warnings when work slips, and an
        open board anyone can pick work from.
      </p>
      <div className="buttonRow">
        {signInReady && (
          <Link className="button" href="/spaces">
            Sign in with Google
          </Link>
        )}
        <Link className={signInReady ? 'button secondary' : 'button'} href="/demo">
          Open the demo
        </Link>
      </div>
      <div className="facts">
        <div>
          <b>Structure</b>
          Every team and sub-team on one tree, with who leads it.
        </div>
        <div>
          <b>Early warning</b>
          Overdue and blocked work rolls up to the people above.
        </div>
        <div>
          <b>Open board</b>
          Unowned work anyone can claim.
        </div>
      </div>
      <p className="note">
        {signInReady
          ? "The demo uses Antaragni's team names with made-up people and tasks."
          : "The demo uses Antaragni's team names with made-up people and tasks. Sign-in appears here once a Supabase project is connected."}
      </p>
    </main>
  );
}
