import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { PageTop } from '@/components/PageTop';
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
      <PageTop>
        <form action="/auth/signout" method="post">
          <button type="submit" className="button secondary">
            <Icon name="logout" size={18} />
            Sign out
          </button>
        </form>
      </PageTop>
      <h1>Your spaces</h1>

      {error && ERRORS[error] && <p className="errorText">{ERRORS[error]}</p>}
      {loadError && <p className="errorText">Could not load your spaces. Please refresh.</p>}

      {spaces.length === 0 && !loadError ? (
        <p className="lede">You are not in any space yet. Create one for your fest or project, or paste an invite link.</p>
      ) : (
        <ul className="spaceList panel">
          {spaces.map(({ role, space }) => (
            <li key={space.id}>
              <Link href={`/spaces/${space.id}`}>
                <strong>{space.name}</strong>
                <span className="label">
                  {role === 'coordinator' ? 'Coordinator' : role === 'head' ? 'Head' : role === 'sub_head' ? 'Sub-head' : 'Member'}
                  {space.event_date ? ` · ${space.event_date}` : ''}
                </span>
                <Icon name="chevR" size={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="panel">
        <div className="panelHead">
          <h2>Create a space</h2>
        </div>
        <form action={createSpaceAction} className="form">
          <label>
            Name
            <input name="name" required maxLength={120} placeholder="Antaragni '26" />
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

      <section className="panel">
        <div className="panelHead">
          <h2>Join with an invite</h2>
        </div>
        <form action={joinSpaceAction} className="form">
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
