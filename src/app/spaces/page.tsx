import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import { createSpaceAction, joinSpaceAction } from './actions';

export const metadata = { title: 'Your spaces, Sangam' };
export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  name: 'Give the space a name (up to 120 characters).',
  date: 'That date did not look right.',
  create: 'Could not create the space. Please try again.',
  code: 'Paste an invite link or code first.',
};

interface SpaceRef {
  id: string;
  name: string;
  event_date: string | null;
}

export default async function SpacesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!supabaseEnv()) redirect('/login');
  const { error } = await searchParams;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect('/login?next=/spaces');

  const { data, error: loadError } = await supabase
    .from('members')
    .select('role, spaces(id, name, event_date)')
    .eq('user_id', auth.user.id);

  // The embedded relation comes back as an object, or an array in some client versions.
  const spaces: { role: string; space: SpaceRef }[] = [];
  for (const row of (data ?? []) as unknown as { role: string; spaces: SpaceRef | SpaceRef[] | null }[]) {
    const space = Array.isArray(row.spaces) ? row.spaces[0] : row.spaces;
    if (space) spaces.push({ role: row.role, space });
  }
  spaces.sort((a, b) => a.space.name.localeCompare(b.space.name));

  return (
    <main className="page">
      <header className="pageHeader">
        <h1>Your spaces</h1>
        <form action="/auth/signout" method="post">
          <button type="submit" className="button secondary">
            Sign out
          </button>
        </form>
      </header>

      {error && ERRORS[error] && <p className="errorText">{ERRORS[error]}</p>}
      {loadError && <p className="errorText">Could not load your spaces. Please refresh.</p>}

      {spaces.length === 0 && !loadError ? (
        <p className="muted">You are not in any space yet. Create one, or join with an invite link.</p>
      ) : (
        <ul className="spaceList">
          {spaces.map(({ role, space }) => (
            <li key={space.id}>
              <Link href={`/spaces/${space.id}`}>
                <strong>{space.name}</strong>
                <span className="muted">
                  {role === 'coordinator' ? 'Coordinator' : role === 'head' ? 'Head' : role === 'sub_head' ? 'Sub-head' : 'Member'}
                  {space.event_date ? ` · ${space.event_date}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="card">
        <h2>Create a space</h2>
        <form action={createSpaceAction} className="stack">
          <label>
            Name
            <input name="name" required maxLength={120} placeholder="Antaragni 2026" />
          </label>
          <label>
            Event date (optional)
            <input name="eventDate" type="date" />
          </label>
          <button type="submit" className="button">
            Create space
          </button>
        </form>
      </section>

      <section className="card">
        <h2>Join with an invite</h2>
        <form action={joinSpaceAction} className="stack">
          <label>
            Invite link or code
            <input name="code" required placeholder="Paste it here" autoComplete="off" />
          </label>
          <button type="submit" className="button secondary">
            Continue
          </button>
        </form>
      </section>
    </main>
  );
}
