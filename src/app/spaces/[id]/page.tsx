import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { SpaceView } from '@/components/SpaceView';
import { supabaseEnv } from '@/lib/supabase/env';
import { loadSnapshot } from '@/lib/supabase/loadSnapshot';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Space, Sangam' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SpacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!supabaseEnv()) redirect('/login');
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/spaces/${id}`)}`);

  const today = new Date().toISOString().slice(0, 10);
  const snapshot = await loadSnapshot(supabase, id, auth.user.id, today);
  if (!snapshot) notFound();

  return (
    <>
      <nav className="backBar">
        <Link href="/spaces">← All spaces</Link>
      </nav>
      <SpaceView snapshot={snapshot} />
    </>
  );
}
