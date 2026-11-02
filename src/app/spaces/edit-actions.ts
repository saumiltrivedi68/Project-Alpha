'use server';

import { revalidatePath } from 'next/cache';
import { friendlyError, NOT_ALLOWED } from '@/lib/dbErrors';
import { parseRequestInput, REQUEST_NOTE_LIMIT } from '@/lib/requests';
import { TEMPLATES, type TemplateKey } from '@/lib/templates';
import { parsePhone, parseRunInput, RUN_LIMITS } from '@/lib/eventDay';
import type { RunStatus } from '@/lib/types';
import type { EditOutcome } from '@/lib/edits';
import { createClient } from '@/lib/supabase/server';
import { supabaseEnv } from '@/lib/supabase/env';
import {
  parseAttachment,
  parseChecklistText,
  parseDependencyInput,
  parseMemberInput,
  parseNodeInput,
  parseSpaceSettings,
  parseTaskInput,
  parseTaskStatusInput,
  type Result,
} from '@/lib/validate';

/*
 * Editing a real space. Every write goes through Supabase as the signed-in
 * person, so row-level security and the rules in supabase/migrations decide
 * what is allowed; nothing here widens that. When a rule quietly filters a
 * row out, Supabase reports success with no rows, so each write asks for the
 * changed rows back and treats none as "not allowed".
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD_REQUEST: EditOutcome = { ok: false, error: 'Something went wrong with the form. Please refresh and try again.' };

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Write = { data: unknown[] | null; error: { message: string } | null };

async function session(spaceId: string): Promise<{ supabase: Supabase; userId: string } | EditOutcome> {
  if (!supabaseEnv() || !UUID.test(spaceId)) return BAD_REQUEST;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, error: 'Your sign-in has expired. Sign in again and retry.' };
  return { supabase, userId: data.user.id };
}

function done(spaceId: string, result: Write): EditOutcome {
  if (result.error) return { ok: false, error: friendlyError(result.error.message) };
  if (!result.data || result.data.length === 0) return { ok: false, error: NOT_ALLOWED };
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true };
}

const ids = (...values: (string | null)[]) => values.every((v) => v === null || UUID.test(v));
const invalid = <T,>(r: Result<T>): EditOutcome => ({ ok: false, error: r.ok ? '' : r.error });

// ---------------------------------------------------------------- teams

export async function addNodeAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseNodeInput(raw);
  if (!input.ok) return invalid(input);
  const { name, parentId, headMemberId } = input.value;
  if (!ids(parentId, headMemberId)) return BAD_REQUEST;

  const last = parentId
    ? await s.supabase.from('nodes').select('sort').eq('space_id', spaceId).eq('parent_id', parentId).order('sort', { ascending: false }).limit(1)
    : await s.supabase.from('nodes').select('sort').eq('space_id', spaceId).is('parent_id', null).order('sort', { ascending: false }).limit(1);
  const sort = ((last.data?.[0]?.sort as number | undefined) ?? 0) + 1;

  return done(
    spaceId,
    await s.supabase
      .from('nodes')
      .insert({ space_id: spaceId, name, parent_id: parentId, head_member_id: headMemberId, sort })
      .select('id'),
  );
}

export async function updateNodeAction(spaceId: string, nodeId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseNodeInput(raw);
  if (!input.ok) return invalid(input);
  const { name, parentId, headMemberId } = input.value;
  if (!ids(nodeId, parentId, headMemberId)) return BAD_REQUEST;
  return done(
    spaceId,
    await s.supabase
      .from('nodes')
      .update({ name, parent_id: parentId, head_member_id: headMemberId })
      .eq('id', nodeId)
      .eq('space_id', spaceId)
      .select('id'),
  );
}

export async function deleteNodeAction(spaceId: string, nodeId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(nodeId)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('nodes').delete().eq('id', nodeId).eq('space_id', spaceId).select('id'));
}

export async function addDependencyAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseDependencyInput(raw);
  if (!input.ok) return invalid(input);
  const { nodeId, waitsOnNodeId, note } = input.value;
  if (!ids(nodeId, waitsOnNodeId)) return BAD_REQUEST;
  return done(
    spaceId,
    await s.supabase
      .from('node_dependencies')
      .insert({ space_id: spaceId, node_id: nodeId, waits_on_node_id: waitsOnNodeId, note })
      .select('id'),
  );
}

export async function removeDependencyAction(spaceId: string, depId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(depId)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('node_dependencies').delete().eq('id', depId).eq('space_id', spaceId).select('id'));
}

// ---------------------------------------------------------------- tasks

export async function addTaskAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseTaskInput(raw);
  if (!input.ok) return invalid(input);
  const t = input.value;
  if (!ids(t.nodeId, t.ownerMemberId)) return BAD_REQUEST;

  const me = await s.supabase.from('members').select('id').eq('space_id', spaceId).eq('user_id', s.userId).maybeSingle();
  if (me.error || !me.data) return { ok: false, error: NOT_ALLOWED };

  return done(
    spaceId,
    await s.supabase
      .from('tasks')
      .insert({
        space_id: spaceId,
        node_id: t.nodeId,
        title: t.title,
        notes: t.notes,
        owner_member_id: t.ownerMemberId,
        created_by_member_id: me.data.id,
        open_to_claim: t.openToClaim,
        due_at: t.dueAt,
        size: t.size,
        status: t.status,
        blocked_reason: t.blockedReason,
      })
      .select('id'),
  );
}

export async function updateTaskAction(spaceId: string, taskId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseTaskInput(raw);
  if (!input.ok) return invalid(input);
  const t = input.value;
  if (!ids(taskId, t.nodeId, t.ownerMemberId)) return BAD_REQUEST;
  return done(
    spaceId,
    await s.supabase
      .from('tasks')
      .update({
        node_id: t.nodeId,
        title: t.title,
        notes: t.notes,
        owner_member_id: t.ownerMemberId,
        open_to_claim: t.openToClaim,
        due_at: t.dueAt,
        size: t.size,
        status: t.status,
        blocked_reason: t.blockedReason,
      })
      .eq('id', taskId)
      .eq('space_id', spaceId)
      .select('id'),
  );
}

export async function updateTaskStatusAction(spaceId: string, taskId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseTaskStatusInput(raw);
  if (!input.ok) return invalid(input);
  if (!ids(taskId)) return BAD_REQUEST;
  const { status, blockedReason, notes } = input.value;
  return done(
    spaceId,
    await s.supabase
      .from('tasks')
      .update({ status, blocked_reason: blockedReason, notes })
      .eq('id', taskId)
      .eq('space_id', spaceId)
      .select('id'),
  );
}

export async function deleteTaskAction(spaceId: string, taskId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(taskId)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('tasks').delete().eq('id', taskId).eq('space_id', spaceId).select('id'));
}

export async function claimTaskAction(spaceId: string, taskId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(taskId)) return BAD_REQUEST;
  const { error } = await s.supabase.rpc('claim_task', { p_task: taskId });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true };
}

// ---------------------------------------------------------------- people and settings

export async function updateMemberAction(spaceId: string, memberId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseMemberInput(raw);
  if (!input.ok) return invalid(input);
  const { role, parentMemberId, nodeId } = input.value;
  if (!ids(memberId, parentMemberId, nodeId)) return BAD_REQUEST;
  return done(
    spaceId,
    await s.supabase
      .from('members')
      .update({ role, parent_member_id: parentMemberId, node_id: nodeId })
      .eq('id', memberId)
      .eq('space_id', spaceId)
      .select('id'),
  );
}

export async function updateSpaceAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseSpaceSettings(raw);
  if (!input.ok) return invalid(input);
  return done(
    spaceId,
    await s.supabase
      .from('spaces')
      .update({
        name: input.value.name,
        event_date: input.value.eventDate,
        tree_visibility: input.value.treeVisibility,
        members_can_self_create: input.value.membersCanSelfCreate,
      })
      .eq('id', spaceId)
      .select('id'),
  );
}

// ---------------------------------------------------------------- checklists and files

export async function addChecklistItemAction(spaceId: string, taskId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const text = parseChecklistText(raw);
  if (!text.ok) return invalid(text);
  if (!ids(taskId)) return BAD_REQUEST;
  const last = await s.supabase.from('task_checklist_items').select('sort').eq('task_id', taskId).order('sort', { ascending: false }).limit(1);
  const sort = ((last.data?.[0]?.sort as number | undefined) ?? 0) + 1;
  return done(
    spaceId,
    await s.supabase.from('task_checklist_items').insert({ task_id: taskId, space_id: spaceId, text: text.value, sort }).select('id'),
  );
}

export async function setChecklistItemDoneAction(spaceId: string, itemId: string, isDone: boolean): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(itemId) || typeof isDone !== 'boolean') return BAD_REQUEST;
  return done(
    spaceId,
    await s.supabase.from('task_checklist_items').update({ done: isDone }).eq('id', itemId).eq('space_id', spaceId).select('id'),
  );
}

export async function deleteChecklistItemAction(spaceId: string, itemId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(itemId)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('task_checklist_items').delete().eq('id', itemId).eq('space_id', spaceId).select('id'));
}

/** Records a file the browser has already uploaded to storage at `path`. */
export async function recordAttachmentAction(
  spaceId: string,
  taskId: string,
  path: string,
  raw: { name: string; size: number; type: string },
): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(taskId) || typeof path !== 'string' || !path.startsWith(`${spaceId}/${taskId}/`)) return BAD_REQUEST;
  const file = parseAttachment(raw);
  if (!file.ok) return invalid(file);
  const me = await s.supabase.from('members').select('id').eq('space_id', spaceId).eq('user_id', s.userId).maybeSingle();
  if (me.error || !me.data) return { ok: false, error: NOT_ALLOWED };
  return done(
    spaceId,
    await s.supabase
      .from('task_attachments')
      .insert({
        task_id: taskId,
        space_id: spaceId,
        path,
        name: file.value.name,
        size_bytes: file.value.sizeBytes,
        mime: file.value.mime,
        uploaded_by_member_id: me.data.id,
      })
      .select('id'),
  );
}

export async function deleteAttachmentAction(spaceId: string, attachmentId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(attachmentId)) return BAD_REQUEST;
  const row = await s.supabase.from('task_attachments').select('path').eq('id', attachmentId).eq('space_id', spaceId).maybeSingle();
  if (row.error || !row.data) return { ok: false, error: NOT_ALLOWED };
  // Remove the file first: if that is refused, the record stays and still points at it.
  const removed = await s.supabase.storage.from('attachments').remove([row.data.path as string]);
  if (removed.error || !removed.data?.length) return { ok: false, error: NOT_ALLOWED };
  return done(spaceId, await s.supabase.from('task_attachments').delete().eq('id', attachmentId).select('id'));
}

// ---------------------------------------------------------------- requests

export async function askRequestAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseRequestInput(raw);
  if (!input.ok) return invalid(input);
  const { taskId, kind, note, proposedDue, proposedOwnerMemberId } = input.value;
  if (!ids(taskId, proposedOwnerMemberId)) return BAD_REQUEST;
  const { data: me } = await s.supabase.from('members').select('id').eq('space_id', spaceId).eq('user_id', s.userId).maybeSingle();
  if (!me) return { ok: false, error: NOT_ALLOWED };
  const result = await s.supabase
    .from('task_requests')
    .insert({
      space_id: spaceId,
      task_id: taskId,
      kind,
      from_member_id: me.id,
      note,
      proposed_due: proposedDue,
      proposed_owner_member_id: proposedOwnerMemberId,
    })
    .select('id');
  return done(spaceId, result);
}

export async function decideRequestAction(
  spaceId: string,
  requestId: string,
  approve: boolean,
  note: string | null,
  newOwnerId: string | null,
): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(requestId, newOwnerId) || typeof approve !== 'boolean') return BAD_REQUEST;
  const trimmed = typeof note === 'string' ? note.trim() || null : null;
  if (trimmed && trimmed.length > REQUEST_NOTE_LIMIT) return { ok: false, error: `Keep the note under ${REQUEST_NOTE_LIMIT} characters.` };
  const { error } = await s.supabase.rpc('decide_request', {
    p_request: requestId,
    p_approve: approve,
    p_note: trimmed,
    p_new_owner: newOwnerId,
  });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true };
}

export async function withdrawRequestAction(spaceId: string, requestId: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(requestId)) return BAD_REQUEST;
  const result = await s.supabase.from('task_requests').update({ status: 'withdrawn' }).eq('id', requestId).select('id');
  return done(spaceId, result);
}

// ---------------------------------------------------------------- templates

/**
 * Adds a template's teams to an empty space: the top-level teams first, then
 * each one's sub-teams. Row-level security lets only the coordinator add
 * top-level teams. Not one transaction: if the network drops halfway, the
 * teams already added stay, and the message says so.
 */
export async function applyTemplateAction(spaceId: string, key: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!(key in TEMPLATES)) return BAD_REQUEST;
  const template = TEMPLATES[key as TemplateKey];
  const existing = await s.supabase.from('nodes').select('id').eq('space_id', spaceId).limit(1);
  if (existing.error) return { ok: false, error: friendlyError(existing.error.message) };
  if ((existing.data ?? []).length > 0) return { ok: false, error: 'Templates are for a space with no teams yet.' };

  const tops = await s.supabase
    .from('nodes')
    .insert(template.teams.map((t, i) => ({ space_id: spaceId, name: t.name, parent_id: null, sort: i + 1 })))
    .select('id, name');
  if (tops.error) return { ok: false, error: friendlyError(tops.error.message) };
  if (!tops.data || tops.data.length === 0) return { ok: false, error: NOT_ALLOWED };

  const children = template.teams.flatMap((t) => {
    const parent = tops.data.find((row) => row.name === t.name);
    return parent ? (t.children ?? []).map((name, i) => ({ space_id: spaceId, name, parent_id: parent.id, sort: i + 1 })) : [];
  });
  if (children.length > 0) {
    const subs = await s.supabase.from('nodes').insert(children).select('id');
    if (subs.error || !subs.data?.length) {
      revalidatePath(`/spaces/${spaceId}`);
      return { ok: false, error: 'The teams were added, but not all of their sub-teams. Add the rest by hand.' };
    }
  }
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true };
}

// ---------------------------------------------------------------- event day

async function spaceZone(supabase: Supabase, spaceId: string): Promise<string> {
  const { data } = await supabase.from('spaces').select('timezone').eq('id', spaceId).maybeSingle();
  return (data?.timezone as string | undefined) || 'Asia/Kolkata';
}

const runRow = (spaceId: string, v: ReturnType<typeof parseRunInput> & { ok: true }) => ({
  space_id: spaceId,
  title: v.value.title,
  place: v.value.place,
  node_id: v.value.nodeId,
  owner_member_id: v.value.ownerMemberId,
  starts_at: v.value.startsAt,
  ends_at: v.value.endsAt,
  note: v.value.note,
});

export async function addRunItemAction(spaceId: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseRunInput(raw, await spaceZone(s.supabase, spaceId));
  if (!input.ok) return invalid(input);
  if (!ids(input.value.nodeId, input.value.ownerMemberId)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('run_of_show').insert(runRow(spaceId, input)).select('id'));
}

export async function updateRunItemAction(spaceId: string, id: string, raw: unknown): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const input = parseRunInput(raw, await spaceZone(s.supabase, spaceId));
  if (!input.ok) return invalid(input);
  if (!ids(id, input.value.nodeId, input.value.ownerMemberId)) return BAD_REQUEST;
  const { space_id: _space, ...changes } = runRow(spaceId, input);
  return done(spaceId, await s.supabase.from('run_of_show').update(changes).eq('id', id).select('id'));
}

export async function deleteRunItemAction(spaceId: string, id: string): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(id)) return BAD_REQUEST;
  return done(spaceId, await s.supabase.from('run_of_show').delete().eq('id', id).select('id'));
}

const RUN_STATUSES: RunStatus[] = ['upcoming', 'live', 'done', 'delayed', 'cancelled'];

export async function setRunStatusAction(spaceId: string, id: string, status: RunStatus, note: string | null): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  if (!ids(id) || !RUN_STATUSES.includes(status)) return BAD_REQUEST;
  const trimmed = typeof note === 'string' ? note.trim() || null : null;
  if (trimmed && trimmed.length > RUN_LIMITS.note) return { ok: false, error: `Keep the note under ${RUN_LIMITS.note} characters.` };
  return done(spaceId, await s.supabase.from('run_of_show').update({ status, note: trimmed }).eq('id', id).select('id'));
}

export async function setMyPhoneAction(spaceId: string, phone: string | null): Promise<EditOutcome> {
  const s = await session(spaceId);
  if ('ok' in s) return s;
  const parsed = parsePhone(typeof phone === 'string' ? phone : '');
  if (!parsed.ok) return invalid(parsed);
  const { error } = await s.supabase.rpc('set_my_phone', { p_space: spaceId, p_phone: parsed.value ?? '' });
  if (error) return { ok: false, error: friendlyError(error.message) };
  revalidatePath(`/spaces/${spaceId}`);
  return { ok: true };
}
