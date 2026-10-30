import Link from 'next/link';
import { supabaseEnv } from '@/lib/supabase/env';

export default function Home() {
  const signInReady = supabaseEnv() !== null;
  return (
    <main className="landing">
      <h1>Sangam</h1>
      <p>
        One place for a big event or a group project: a tree of who owns what, an early warning when something is
        stuck, and an open board anyone can pick work from.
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
      <p className="muted">
        {signInReady
          ? 'The demo runs on made-up sample data.'
          : 'The demo runs on made-up sample data. Sign-in appears here once a Supabase project is connected.'}
      </p>
    </main>
  );
}
