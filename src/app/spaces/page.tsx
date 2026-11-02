import { redirect } from 'next/navigation';
import { supabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import { createSpaceAction, joinSpaceAction } from './actions';
import { SpacesBody, type SpaceRow } from './SpacesBody';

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
  const spaces: SpaceRow[] = [];
  for (const row of (data ?? []) as unknown as { role: string; spaces: SpaceRef | SpaceRef[] | null }[]) {
    const space = Array.isArray(row.spaces) ? row.spaces[0] : row.spaces;
    if (space) spaces.push({ role: row.role, space });
  }
  spaces.sort((a, b) => a.space.name.localeCompare(b.space.name));

  return (
    <SpacesBody
      spaces={spaces}
      email={auth.user.email ?? null}
      today={new Date().toISOString().slice(0, 10)}
      error={error && ERRORS[error] ? ERRORS[error] : null}
      loadError={Boolean(loadError)}
      createAction={createSpaceAction}
      joinAction={joinSpaceAction}
    />
  );
}
