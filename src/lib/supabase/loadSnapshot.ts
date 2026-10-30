import type { SupabaseClient } from '@supabase/supabase-js';
import type { SpaceSnapshot } from '../snapshot';
import { buildSnapshot, type SpaceRows } from './mapRows';

/**
 * Reads one space as the signed-in person. Row-level security in the database
 * decides which teams and tasks come back, so this never filters by role itself.
 * Returns null when the space does not exist or the person is not in it.
 */
export async function loadSnapshot(
  supabase: SupabaseClient,
  spaceId: string,
  userId: string,
  today: string,
): Promise<SpaceSnapshot | null> {
  const [space, members, nodes, tasks, deps, checklist, attachments, requests, runOfShow] = await Promise.all([
    supabase
      .from('spaces')
      .select('id, name, event_date, tree_visibility, members_can_self_create, invite_code, timezone')
      .eq('id', spaceId)
      .maybeSingle(),
    supabase.from('members').select('id, space_id, user_id, role, parent_member_id, node_id, phone').eq('space_id', spaceId),
    supabase.from('nodes').select('id, space_id, parent_id, name, head_member_id, sort').eq('space_id', spaceId),
    supabase
      .from('tasks')
      .select('id, space_id, node_id, title, notes, owner_member_id, created_by_member_id, size, status, due_at, blocked_reason, open_to_claim, done_at')
      .eq('space_id', spaceId),
    supabase.from('node_dependencies').select('id, space_id, node_id, waits_on_node_id, note').eq('space_id', spaceId),
    supabase.from('task_checklist_items').select('id, task_id, space_id, text, done, sort').eq('space_id', spaceId),
    supabase
      .from('task_attachments')
      .select('id, task_id, space_id, path, name, size_bytes, mime, uploaded_by_member_id, created_at')
      .eq('space_id', spaceId),
    supabase
      .from('task_requests')
      .select(
        'id, space_id, task_id, kind, from_member_id, note, proposed_due, proposed_owner_member_id, status, decided_by_member_id, decision_note, decided_at, created_at',
      )
      .eq('space_id', spaceId),
    supabase
      .from('run_of_show')
      .select('id, space_id, node_id, owner_member_id, title, place, starts_at, ends_at, status, note')
      .eq('space_id', spaceId),
  ]);

  for (const result of [space, members, nodes, tasks, deps, checklist, attachments, requests, runOfShow]) {
    if (result.error) throw new Error(result.error.message);
  }
  if (!space.data) return null;

  // members.user_id points at auth.users, so names come from a second query.
  const userIds = (members.data ?? []).map((m) => m.user_id as string);
  const profiles = userIds.length
    ? await supabase.from('profiles').select('id, display_name').in('id', userIds)
    : { data: [], error: null };
  if (profiles.error) throw new Error(profiles.error.message);

  const rows = {
    space: space.data,
    members: members.data ?? [],
    profiles: profiles.data ?? [],
    nodes: nodes.data ?? [],
    tasks: tasks.data ?? [],
    deps: deps.data ?? [],
    checklist: checklist.data ?? [],
    attachments: attachments.data ?? [],
    requests: requests.data ?? [],
    runOfShow: runOfShow.data ?? [],
  } as SpaceRows;

  return buildSnapshot(rows, userId, today);
}
