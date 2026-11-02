'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    const { error } = await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    // On success the browser leaves for Google, so only a failure comes back here.
    if (error) {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <>
      <button type="button" className="button large authGoogle" onClick={signIn} disabled={busy}>
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {failed && (
        <p className="formError" role="alert">
          Could not start sign-in. Please try again.
        </p>
      )}
    </>
  );
}
