'use server';

import { redirect } from 'next/navigation';
import { inviteCodeFrom } from '@/lib/safeNext';
import { createClient } from '@/lib/supabase/server';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function createSpaceAction(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim();
  const rawDate = String(formData.get('eventDate') ?? '').trim();
  if (name.length < 1 || name.length > 120) redirect('/spaces?error=name');
  if (rawDate && !DATE.test(rawDate)) redirect('/spaces?error=date');

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect('/login?next=/spaces');

  const { data, error } = await supabase.rpc('create_space', {
    p_name: name,
    p_event_date: rawDate || null,
  });
  if (error || typeof data !== 'string') redirect('/spaces?error=create');
  redirect(`/spaces/${data}`);
}

export async function joinSpaceAction(formData: FormData) {
  const code = inviteCodeFrom(String(formData.get('code') ?? ''));
  if (!code) redirect('/spaces?error=code');
  redirect(`/join/${code}`);
}

export async function confirmJoinAction(formData: FormData) {
  const code = inviteCodeFrom(String(formData.get('code') ?? ''));
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/join/${code}`)}`);

  const { data, error } = await supabase.rpc('join_space', { p_code: code });
  if (error || typeof data !== 'string') redirect(`/join/${code}?error=1`);
  redirect(`/spaces/${data}`);
}
