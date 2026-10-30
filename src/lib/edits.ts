import { descendantIds } from './tree';
import {
  canManageChecklist,
  canRemoveAttachment,
  canWorkOnTask,
  canClaim,
  canCreateTask,
  canChangeNode,
  canEditNode,
  canManagePeople,
  canManageStructure,
  isAncestor,
  moveTargets,
  taskEditRight,
  visibleNodeIds,
} from './permissions';
import type { SpaceSnapshot } from './snapshot';
import type { Attachment, RunStatus, Task } from './types';
import { NOT_ALLOWED } from './dbErrors';
import type {
  AttachmentInput,
  DependencyInput,
  MemberInput,
  NodeInput,
  SpaceSettingsInput,
  TaskInput,
  TaskStatusInput,
} from './validate';

/**
 * Edits applied to a snapshot in the browser, for the demo. They follow the
 * same rules as the database (see supabase/migrations) and return the same
 * kind of message when something is not allowed. Real spaces never use these:
 * there the database decides.
 */

export type EditOutcome = { ok: true } | { ok: false; error: string };
export type Applied = { ok: true; snapshot: SpaceSnapshot } | { ok: false; error: string };

/** The operations every editing form needs. One version writes to Supabase, one to the demo. */
export interface Editor {
  addNode(input: NodeInput): Promise<EditOutcome>;
  updateNode(id: string, input: NodeInput): Promise<EditOutcome>;
  deleteNode(id: string): Promise<EditOutcome>;
  addDependency(input: DependencyInput): Promise<EditOutcome>;
  removeDependency(id: string): Promise<EditOutcome>;
  addTask(input: TaskInput): Promise<EditOutcome>;
  updateTask(id: string, input: TaskInput): Promise<EditOutcome>;
  updateTaskStatus(id: string, input: TaskStatusInput): Promise<EditOutcome>;
  deleteTask(id: string): Promise<EditOutcome>;
  claimTask(id: string): Promise<EditOutcome>;
  updateMember(id: string, input: MemberInput): Promise<EditOutcome>;
  updateSpace(input: SpaceSettingsInput): Promise<EditOutcome>;
  addChecklistItem(taskId: string, text: string): Promise<EditOutcome>;
  setChecklistItemDone(id: string, done: boolean): Promise<EditOutcome>;
  deleteChecklistItem(id: string): Promise<EditOutcome>;
  addAttachment(taskId: string, file: File): Promise<EditOutcome>;
  deleteAttachment(id: string): Promise<EditOutcome>;
  /** A short-lived link to open the file, or null if it cannot be opened. */
  attachmentUrl(attachment: Attachment): Promise<string | null>;
  /** Asks the people above for more time, help, or to hand the task over. */
  askRequest(input: unknown): Promise<EditOutcome>;
  /** Approves or declines; approving a hand-over may name who takes it. */
  decideRequest(id: string, approve: boolean, note: string | null, newOwnerId: string | null): Promise<EditOutcome>;
  withdrawRequest(id: string): Promise<EditOutcome>;
  /** Fills an empty space with a ready-made tree. Coordinator only. */
  applyTemplate(key: string): Promise<EditOutcome>;
  addRunItem(input: unknown): Promise<EditOutcome>;
  updateRunItem(id: string, input: unknown): Promise<EditOutcome>;
  deleteRunItem(id: string): Promise<EditOutcome>;
  setRunStatus(id: string, status: RunStatus, note: string | null): Promise<EditOutcome>;
  /** Shares (or clears, with null) the signed-in person's number on the contact sheet. */
  setMyPhone(phone: string | null): Promise<EditOutcome>;
}

export { NOT_ALLOWED } from './dbErrors';

const no = (error: string): Applied => ({ ok: false, error });
const yes = (snapshot: SpaceSnapshot): Applied => ({ ok: true, snapshot });

let counter = 0;
const newId = (prefix: string) => `${prefix}-new-${(counter += 1)}`;

function stamp(task: Task, previous: Task | null, today: string): Task {
  const doneAt =
    task.status === 'done' ? (previous?.status === 'done' ? previous.doneAt : today) : null;
  return { ...task, doneAt, blockedReason: task.status === 'blocked' ? task.blockedReason : null };
}

function visible(s: SpaceSnapshot): Set<string> {
  return visibleNodeIds(s.me, s.space, s.nodes);
}

// ---------------------------------------------------------------- teams

export function addNode(s: SpaceSnapshot, input: NodeInput): Applied {
  if (input.parentId && !s.nodes.some((n) => n.id === input.parentId)) return no('That parent team no longer exists.');
  if (!canManageStructure(s.me, input.parentId, s.nodes)) return no(NOT_ALLOWED);
  if (input.headMemberId && !s.members.some((m) => m.id === input.headMemberId)) return no('That person is not in this space.');
  const siblings = s.nodes.filter((n) => n.parentId === input.parentId);
  const node = {
    id: newId('node'),
    spaceId: s.space.id,
    parentId: input.parentId,
    name: input.name,
    headMemberId: input.headMemberId,
    sort: Math.max(0, ...siblings.map((n) => n.sort)) + 1,
  };
  return yes({ ...s, nodes: [...s.nodes, node] });
}

export function updateNode(s: SpaceSnapshot, id: string, input: NodeInput): Applied {
  const node = s.nodes.find((n) => n.id === id);
  if (!node) return no('That team no longer exists.');
  if (!canChangeNode(s.me, node, s.nodes)) return no(NOT_ALLOWED);
  if (input.parentId !== node.parentId) {
    if (input.parentId === id || (input.parentId && descendantIds(s.nodes, id).includes(input.parentId))) {
      return no('A team cannot be moved under itself or one of its own sub-teams.');
    }
    if (!moveTargets(s.me, node, s.nodes).includes(input.parentId)) return no(NOT_ALLOWED);
  }
  if (input.headMemberId && !s.members.some((m) => m.id === input.headMemberId)) return no('That person is not in this space.');
  const nodes = s.nodes.map((n) =>
    n.id === id ? { ...n, name: input.name, parentId: input.parentId, headMemberId: input.headMemberId } : n,
  );
  return yes({ ...s, nodes });
}

/** Deletes a team with everything below it and all their tasks, as the database's cascade does. */
export function deleteNode(s: SpaceSnapshot, id: string): Applied {
  const node = s.nodes.find((n) => n.id === id);
  if (!node) return no('That team no longer exists.');
  if (!canChangeNode(s.me, node, s.nodes)) return no(NOT_ALLOWED);
  const gone = new Set([id, ...descendantIds(s.nodes, id)]);
  const goneTasks = new Set(s.tasks.filter((t) => gone.has(t.nodeId)).map((t) => t.id));
  return yes({
    ...s,
    nodes: s.nodes.filter((n) => !gone.has(n.id)),
    tasks: s.tasks.filter((t) => !gone.has(t.nodeId)),
    checklist: s.checklist.filter((c) => !goneTasks.has(c.taskId)),
    attachments: s.attachments.filter((a) => !goneTasks.has(a.taskId)),
    deps: s.deps.filter((d) => !gone.has(d.nodeId) && !gone.has(d.waitsOnNodeId)),
    members: s.members.map((m) => (m.nodeId && gone.has(m.nodeId) ? { ...m, nodeId: null } : m)),
  });
}

export function addDependency(s: SpaceSnapshot, input: DependencyInput): Applied {
  if (!s.nodes.some((n) => n.id === input.nodeId) || !s.nodes.some((n) => n.id === input.waitsOnNodeId)) {
    return no('That team no longer exists.');
  }
  if (!canEditNode(s.me, input.nodeId, s.nodes)) return no(NOT_ALLOWED);
  if (s.deps.some((d) => d.nodeId === input.nodeId && d.waitsOnNodeId === input.waitsOnNodeId)) {
    return no('This team already waits on that one.');
  }
  return yes({ ...s, deps: [...s.deps, { id: newId('dep'), spaceId: s.space.id, ...input }] });
}

export function removeDependency(s: SpaceSnapshot, id: string): Applied {
  const dep = s.deps.find((d) => d.id === id);
  if (!dep) return no('That link no longer exists.');
  if (!canEditNode(s.me, dep.nodeId, s.nodes)) return no(NOT_ALLOWED);
  return yes({ ...s, deps: s.deps.filter((d) => d.id !== id) });
}

// ---------------------------------------------------------------- tasks

export function addTask(s: SpaceSnapshot, input: TaskInput): Applied {
  if (!visible(s).has(input.nodeId)) return no('You cannot add tasks to a team you cannot see.');
  if (!canCreateTask(s.me, input.ownerMemberId, s.members, s.space)) {
    return no(input.ownerMemberId === s.me.id ? 'This space does not let members add their own tasks.' : 'You cannot give a task to that person.');
  }
  const task: Task = {
    id: newId('task'),
    spaceId: s.space.id,
    createdByMemberId: s.me.id,
    doneAt: null,
    ...input,
  };
  return yes({ ...s, tasks: [...s.tasks, stamp(task, null, s.today)] });
}

export function updateTask(s: SpaceSnapshot, id: string, input: TaskInput): Applied {
  const task = s.tasks.find((t) => t.id === id);
  if (!task) return no('That task no longer exists.');
  if (taskEditRight(s.me, task, s.members) !== 'full') return no('You can only update status, blocked reason and notes on this task.');
  if (input.ownerMemberId !== task.ownerMemberId && !canCreateTask(s.me, input.ownerMemberId, s.members, s.space)) {
    return no('You cannot assign this task to that person.');
  }
  if (input.nodeId !== task.nodeId && !visible(s).has(input.nodeId)) return no('You cannot move this task to a team you cannot see.');
  const next = stamp({ ...task, ...input }, task, s.today);
  return yes({ ...s, tasks: s.tasks.map((t) => (t.id === id ? next : t)) });
}

export function updateTaskStatus(s: SpaceSnapshot, id: string, input: TaskStatusInput): Applied {
  const task = s.tasks.find((t) => t.id === id);
  if (!task) return no('That task no longer exists.');
  if (taskEditRight(s.me, task, s.members) === 'none') return no('Not allowed to edit this task.');
  const next = stamp({ ...task, ...input }, task, s.today);
  return yes({ ...s, tasks: s.tasks.map((t) => (t.id === id ? next : t)) });
}

export function deleteTask(s: SpaceSnapshot, id: string): Applied {
  const task = s.tasks.find((t) => t.id === id);
  if (!task) return no('That task no longer exists.');
  if (taskEditRight(s.me, task, s.members) !== 'full') return no(NOT_ALLOWED);
  return yes({
    ...s,
    tasks: s.tasks.filter((t) => t.id !== id),
    checklist: s.checklist.filter((c) => c.taskId !== id),
    attachments: s.attachments.filter((a) => a.taskId !== id),
  });
}

export function claimTask(s: SpaceSnapshot, id: string): Applied {
  const task = s.tasks.find((t) => t.id === id);
  if (!task || !canClaim(task)) return no('This task has already been claimed.');
  return yes({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, ownerMemberId: s.me.id, openToClaim: false } : t)) });
}

// ---------------------------------------------------------------- people and settings

export function updateMember(s: SpaceSnapshot, id: string, input: MemberInput): Applied {
  const member = s.members.find((m) => m.id === id);
  if (!member) return no('That person is no longer in this space.');
  if (!canManagePeople(s.me)) return no(NOT_ALLOWED);
  if (input.parentMemberId && input.parentMemberId !== member.parentMemberId) {
    if (input.parentMemberId === id || isAncestor(s.members, id, input.parentMemberId)) {
      return no('Someone cannot report to themselves or to a person below them.');
    }
  }
  if (member.role === 'coordinator' && input.role !== 'coordinator' && !s.members.some((m) => m.id !== id && m.role === 'coordinator')) {
    return no('A space needs at least one coordinator.');
  }
  const members = s.members.map((m) => (m.id === id ? { ...m, ...input } : m));
  return yes({ ...s, members, me: members.find((m) => m.id === s.me.id) ?? s.me });
}

export function updateSpace(s: SpaceSnapshot, input: SpaceSettingsInput): Applied {
  if (!canManagePeople(s.me)) return no(NOT_ALLOWED);
  return yes({ ...s, space: { ...s.space, ...input } });
}

// ---------------------------------------------------------------- checklists and files

export function addChecklistItem(s: SpaceSnapshot, taskId: string, text: string): Applied {
  const task = s.tasks.find((t) => t.id === taskId);
  if (!task) return no('That task no longer exists.');
  if (!canManageChecklist(s.me, task, s.members)) return no(NOT_ALLOWED);
  const sort = Math.max(0, ...s.checklist.filter((c) => c.taskId === taskId).map((c) => c.sort)) + 1;
  return yes({ ...s, checklist: [...s.checklist, { id: newId('item'), taskId, spaceId: s.space.id, text, done: false, sort }] });
}

export function setChecklistItemDone(s: SpaceSnapshot, id: string, done: boolean): Applied {
  const item = s.checklist.find((c) => c.id === id);
  const task = item && s.tasks.find((t) => t.id === item.taskId);
  if (!item || !task) return no('That item no longer exists.');
  if (!canWorkOnTask(s.me, task, s.members)) return no(NOT_ALLOWED);
  return yes({ ...s, checklist: s.checklist.map((c) => (c.id === id ? { ...c, done } : c)) });
}

export function deleteChecklistItem(s: SpaceSnapshot, id: string): Applied {
  const item = s.checklist.find((c) => c.id === id);
  const task = item && s.tasks.find((t) => t.id === item.taskId);
  if (!item || !task) return no('That item no longer exists.');
  if (!canManageChecklist(s.me, task, s.members)) return no(NOT_ALLOWED);
  return yes({ ...s, checklist: s.checklist.filter((c) => c.id !== id) });
}

/** In the demo the file stays in the browser; `path` is a local link to it. */
export function addAttachment(s: SpaceSnapshot, taskId: string, input: AttachmentInput, path: string): Applied {
  const task = s.tasks.find((t) => t.id === taskId);
  if (!task) return no('That task no longer exists.');
  if (!canWorkOnTask(s.me, task, s.members)) return no(NOT_ALLOWED);
  const attachment: Attachment = {
    id: newId('file'),
    taskId,
    spaceId: s.space.id,
    path,
    name: input.name,
    sizeBytes: input.sizeBytes,
    mime: input.mime,
    uploadedByMemberId: s.me.id,
    createdAt: new Date().toISOString(),
  };
  return yes({ ...s, attachments: [...s.attachments, attachment] });
}

export function deleteAttachment(s: SpaceSnapshot, id: string): Applied {
  const file = s.attachments.find((a) => a.id === id);
  const task = file && s.tasks.find((t) => t.id === file.taskId);
  if (!file || !task) return no('That file no longer exists.');
  if (!canRemoveAttachment(s.me, task, file.uploadedByMemberId, s.members)) return no(NOT_ALLOWED);
  return yes({ ...s, attachments: s.attachments.filter((a) => a.id !== id) });
}
