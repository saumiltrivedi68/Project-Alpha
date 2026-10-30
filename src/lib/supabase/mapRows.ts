import type { SpaceSnapshot } from '../snapshot';
import type {
  Attachment,
  ChecklistItem,
  Member,
  NodeDependency,
  RequestKind,
  RequestStatus,
  Role,
  RunItem,
  RunStatus,
  Space,
  Task,
  TaskRequest,
  TaskSize,
  TaskStatus,
  TreeNode,
  TreeVisibility,
} from '../types';

// Row shapes exactly as the database returns them (snake_case column names).
export interface SpaceRow {
  id: string;
  name: string;
  event_date: string | null;
  tree_visibility: string;
  members_can_self_create: boolean;
  invite_code: string;
  timezone?: string | null;
}
export interface MemberRow {
  id: string;
  space_id: string;
  user_id: string;
  role: string;
  parent_member_id: string | null;
  node_id: string | null;
  phone?: string | null;
}
export interface RunRow {
  id: string;
  space_id: string;
  node_id: string | null;
  owner_member_id: string | null;
  title: string;
  place: string | null;
  starts_at: string;
  ends_at: string | null;
  status: string;
  note: string | null;
}
export interface ProfileRow {
  id: string;
  display_name: string;
}
export interface NodeRow {
  id: string;
  space_id: string;
  parent_id: string | null;
  name: string;
  head_member_id: string | null;
  sort: number;
}
export interface TaskRow {
  id: string;
  space_id: string;
  node_id: string;
  title: string;
  notes: string | null;
  owner_member_id: string | null;
  created_by_member_id: string | null;
  size: string;
  status: string;
  due_at: string | null;
  blocked_reason: string | null;
  open_to_claim: boolean;
  done_at: string | null;
}
export interface DependencyRow {
  id: string;
  space_id: string;
  node_id: string;
  waits_on_node_id: string;
  note: string | null;
}

export interface ChecklistRow {
  id: string;
  task_id: string;
  space_id: string;
  text: string;
  done: boolean;
  sort: number;
}
export interface RequestRow {
  id: string;
  space_id: string;
  task_id: string;
  kind: string;
  from_member_id: string;
  note: string | null;
  proposed_due: string | null;
  proposed_owner_member_id: string | null;
  status: string;
  decided_by_member_id: string | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
}
export interface AttachmentRow {
  id: string;
  task_id: string;
  space_id: string;
  path: string;
  name: string;
  size_bytes: number;
  mime: string;
  uploaded_by_member_id: string | null;
  created_at: string;
}

export interface SpaceRows {
  space: SpaceRow;
  members: MemberRow[];
  profiles: ProfileRow[];
  nodes: NodeRow[];
  tasks: TaskRow[];
  deps: DependencyRow[];
  checklist?: ChecklistRow[];
  attachments?: AttachmentRow[];
  requests?: RequestRow[];
  runOfShow?: RunRow[];
}

const ROLES: readonly Role[] = ['coordinator', 'head', 'sub_head', 'member'];
const STATUSES: readonly TaskStatus[] = ['todo', 'doing', 'done', 'blocked'];
const SIZES: readonly TaskSize[] = ['S', 'M', 'L'];
const VISIBILITIES: readonly TreeVisibility[] = ['heads', 'team'];
const RUN_STATUSES: readonly RunStatus[] = ['upcoming', 'live', 'done', 'delayed', 'cancelled'];
const KINDS: readonly RequestKind[] = ['extension', 'help', 'handover'];
const REQUEST_STATUSES: readonly RequestStatus[] = ['pending', 'approved', 'declined', 'withdrawn'];

function oneOf<T extends string>(allowed: readonly T[], value: string, fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Postgres may return a date as 2026-11-05 or a full timestamp; the app wants the date part. */
function dateOnly(value: string | null): string | null {
  return value ? value.slice(0, 10) : null;
}

/** Name shown for someone with no profile name yet. */
const UNNAMED = 'Someone';

/**
 * Turns database rows into the snapshot one screen needs.
 * Returns null when the signed-in user is not a member of the space.
 */
export function buildSnapshot(rows: SpaceRows, userId: string, today: string): SpaceSnapshot | null {
  const names = new Map(rows.profiles.map((p) => [p.id, p.display_name.trim()]));

  const members: Member[] = rows.members.map((m) => ({
    id: m.id,
    spaceId: m.space_id,
    userId: m.user_id,
    name: names.get(m.user_id) || UNNAMED,
    role: oneOf(ROLES, m.role, 'member'),
    parentMemberId: m.parent_member_id,
    phone: m.phone ?? null,
    nodeId: m.node_id,
  }));

  const me = members.find((m) => m.userId === userId);
  if (!me) return null;

  const space: Space = {
    id: rows.space.id,
    name: rows.space.name,
    eventDate: dateOnly(rows.space.event_date),
    treeVisibility: oneOf(VISIBILITIES, rows.space.tree_visibility, 'heads'),
    membersCanSelfCreate: rows.space.members_can_self_create,
    inviteCode: rows.space.invite_code,
    timezone: rows.space.timezone || 'Asia/Kolkata',
  };

  const nodes: TreeNode[] = rows.nodes.map((n) => ({
    id: n.id,
    spaceId: n.space_id,
    parentId: n.parent_id,
    name: n.name,
    headMemberId: n.head_member_id,
    sort: n.sort,
  }));
  const nodeIds = new Set(nodes.map((n) => n.id));

  // Kept even when the task sits in a team this person cannot see (their own work, the open board):
  // the database only returns tasks they may read. The tree map draws only the visible ones.
  const tasks: Task[] = rows.tasks.map((t) => ({
      id: t.id,
      spaceId: t.space_id,
      nodeId: t.node_id,
      title: t.title,
      notes: t.notes ?? null,
      ownerMemberId: t.owner_member_id,
      createdByMemberId: t.created_by_member_id,
      size: oneOf(SIZES, t.size, 'M'),
      status: oneOf(STATUSES, t.status, 'todo'),
      dueAt: dateOnly(t.due_at),
      blockedReason: t.blocked_reason,
      openToClaim: t.open_to_claim,
      doneAt: t.done_at,
    }));

  // A dependency can point at a team the viewer cannot see; drop it rather than draw an arrow to nowhere.
  const deps: NodeDependency[] = rows.deps
    .filter((d) => nodeIds.has(d.node_id) && nodeIds.has(d.waits_on_node_id))
    .map((d) => ({
      id: d.id,
      spaceId: d.space_id,
      nodeId: d.node_id,
      waitsOnNodeId: d.waits_on_node_id,
      note: d.note,
    }));

  const taskIds = new Set(tasks.map((t) => t.id));
  const checklist: ChecklistItem[] = (rows.checklist ?? [])
    .filter((c) => taskIds.has(c.task_id))
    .map((c) => ({ id: c.id, taskId: c.task_id, spaceId: c.space_id, text: c.text, done: c.done, sort: c.sort }));
  const attachments: Attachment[] = (rows.attachments ?? [])
    .filter((a) => taskIds.has(a.task_id))
    .map((a) => ({
      id: a.id,
      taskId: a.task_id,
      spaceId: a.space_id,
      path: a.path,
      name: a.name,
      sizeBytes: a.size_bytes,
      mime: a.mime,
      uploadedByMemberId: a.uploaded_by_member_id,
      createdAt: a.created_at,
    }));

  const requests: TaskRequest[] = (rows.requests ?? [])
    .filter((r) => (KINDS as readonly string[]).includes(r.kind) && (REQUEST_STATUSES as readonly string[]).includes(r.status))
    .map((r) => ({
      id: r.id,
      spaceId: r.space_id,
      taskId: r.task_id,
      kind: r.kind as RequestKind,
      fromMemberId: r.from_member_id,
      note: r.note,
      proposedDue: dateOnly(r.proposed_due),
      proposedOwnerMemberId: r.proposed_owner_member_id,
      status: r.status as RequestStatus,
      decidedByMemberId: r.decided_by_member_id,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at,
      createdAt: r.created_at,
    }));

  const runOfShow: RunItem[] = (rows.runOfShow ?? []).map((r) => ({
    id: r.id,
    spaceId: r.space_id,
    nodeId: r.node_id,
    ownerMemberId: r.owner_member_id,
    title: r.title,
    place: r.place,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    status: oneOf(RUN_STATUSES, r.status, 'upcoming'),
    note: r.note,
  }));

  return { space, me, members, nodes, tasks, deps, checklist, attachments, requests, runOfShow, today, demo: false };
}
