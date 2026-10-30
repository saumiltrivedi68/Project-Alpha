import { NOT_ALLOWED } from './dbErrors';
import type { Applied } from './edits';
import { assignableOwners, canCreateTask, isAncestor, taskEditRight } from './permissions';
import type { SpaceSnapshot } from './snapshot';
import type { Member, RequestKind, RequestStatus, Space, Task, TaskRequest } from './types';
import { isDate, type Result } from './validate';

/*
 * Requests: the owner of a task asks the people above them for more time, for
 * help, or to hand the task over. These mirror 0006_requests.sql for the demo
 * and for showing the right buttons; in a real space the database decides.
 */

export const REQUEST_LABEL: Record<RequestKind, string> = {
  extension: 'More time',
  help: 'Help',
  handover: 'Hand over',
};

export const ASK_LABEL: Record<RequestKind, string> = {
  extension: 'Ask for more time',
  help: 'Ask for help',
  handover: 'Ask to hand over',
};

export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};

export const REQUEST_NOTE_LIMIT = 500;

export interface RequestInput {
  taskId: string;
  kind: RequestKind;
  note: string | null;
  proposedDue: string | null;
  proposedOwnerMemberId: string | null;
}

const KINDS: readonly RequestKind[] = ['extension', 'help', 'handover'];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseRequestInput(raw: unknown): Result<RequestInput> {
  const fail = (error: string): Result<never> => ({ ok: false, error });
  if (typeof raw !== 'object' || raw === null) return fail('Something went wrong with the form. Please refresh and try again.');
  const r = raw as Record<string, unknown>;
  const kind = KINDS.find((k) => k === r.kind);
  if (!kind || typeof r.taskId !== 'string' || !ID.test(r.taskId)) return fail('Something went wrong with the form. Please refresh and try again.');
  const note = typeof r.note === 'string' ? r.note.trim() || null : null;
  if (note && note.length > REQUEST_NOTE_LIMIT) return fail(`Keep the note under ${REQUEST_NOTE_LIMIT} characters.`);
  let proposedDue: string | null = null;
  let proposedOwnerMemberId: string | null = null;
  if (kind === 'extension') {
    proposedDue = typeof r.proposedDue === 'string' ? r.proposedDue : '';
    if (!isDate(proposedDue)) return fail('Pick the new date you need.');
  }
  if (kind === 'help' && !note) return fail('Say what help you need.');
  if (kind === 'handover' && typeof r.proposedOwnerMemberId === 'string' && r.proposedOwnerMemberId !== '') {
    if (!ID.test(r.proposedOwnerMemberId)) return fail('That person was not recognised.');
    proposedOwnerMemberId = r.proposedOwnerMemberId;
  }
  return { ok: true, value: { taskId: r.taskId, kind, note, proposedDue, proposedOwnerMemberId } };
}

/** Why this person cannot ask this kind of request about this task, or null when they can. */
export function askBlocker(me: Member, task: Task, requests: TaskRequest[], kind: RequestKind): string | null {
  if (task.ownerMemberId !== me.id) return 'Only the person who owns a task can ask about it.';
  if (task.status === 'done') return 'This task is finished.';
  if (!me.parentMemberId) return 'There is no one above you to ask.';
  if (requests.some((r) => r.taskId === task.id && r.kind === kind && r.status === 'pending')) {
    return 'You have already asked. Wait for an answer, or withdraw it first.';
  }
  return null;
}

/** People the asker's boss could give the task to, other than the asker: who it makes sense to suggest. */
export function handoverSuggestions(me: Member, members: Member[], space: Space): Member[] {
  const boss = members.find((m) => m.id === me.parentMemberId);
  if (!boss) return [];
  return assignableOwners(boss, members, space).filter((m) => m.id !== me.id);
}

/** People the person answering could hand the task to. */
export function handoverTargets(decider: Member, request: TaskRequest, members: Member[], space: Space): Member[] {
  return assignableOwners(decider, members, space).filter((m) => m.id !== request.fromMemberId);
}

export function canAnswer(me: Member, request: TaskRequest, members: Member[]): boolean {
  return request.status === 'pending' && isAncestor(members, me.id, request.fromMemberId);
}

/** Open requests this person can answer, oldest first. */
export function waitingForMe(s: SpaceSnapshot): TaskRequest[] {
  return s.requests.filter((r) => canAnswer(s.me, r, s.members)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** This person's own requests: open ones first, then answers from the last week. */
export function myRequests(s: SpaceSnapshot): TaskRequest[] {
  const weekAgo = new Date(Date.parse(`${s.today}T00:00:00Z`) - 7 * 864e5).toISOString();
  return s.requests
    .filter((r) => r.fromMemberId === s.me.id && (r.status === 'pending' || (r.decidedAt ?? '') >= weekAgo))
    .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.createdAt.localeCompare(a.createdAt));
}

// ---------------------------------------------------------------- demo edits

let counter = 0;
const no = (error: string): Applied => ({ ok: false, error });

export function askRequest(s: SpaceSnapshot, input: RequestInput): Applied {
  const task = s.tasks.find((t) => t.id === input.taskId);
  if (!task) return no('That task no longer exists.');
  const blocker = askBlocker(s.me, task, s.requests, input.kind);
  if (blocker) return no(blocker);
  if (input.kind === 'extension' && task.dueAt && input.proposedDue! <= task.dueAt) return no('Ask for a date after the current due date.');
  if (input.kind === 'handover' && input.proposedOwnerMemberId === s.me.id) return no('Choose someone else to take the task over.');
  const request: TaskRequest = {
    id: `req-new-${(counter += 1)}`,
    spaceId: s.space.id,
    taskId: task.id,
    kind: input.kind,
    fromMemberId: s.me.id,
    note: input.note,
    proposedDue: input.kind === 'extension' ? input.proposedDue : null,
    proposedOwnerMemberId: input.kind === 'handover' ? input.proposedOwnerMemberId : null,
    status: 'pending',
    decidedByMemberId: null,
    decisionNote: null,
    decidedAt: null,
    createdAt: new Date().toISOString(),
  };
  return { ok: true, snapshot: { ...s, requests: [request, ...s.requests] } };
}

export function decideRequest(s: SpaceSnapshot, id: string, approve: boolean, note: string | null, newOwnerId: string | null): Applied {
  const request = s.requests.find((r) => r.id === id);
  if (!request) return no('That request no longer exists.');
  if (request.status !== 'pending') return no('This request has already been answered.');
  if (!canAnswer(s.me, request, s.members)) return no('Only someone above the person who asked can answer.');
  const trimmed = note?.trim() || null;
  if (trimmed && trimmed.length > REQUEST_NOTE_LIMIT) return no(`Keep the note under ${REQUEST_NOTE_LIMIT} characters.`);

  let tasks = s.tasks;
  let owner = request.proposedOwnerMemberId;
  if (approve) {
    const task = s.tasks.find((t) => t.id === request.taskId);
    if (!task || task.ownerMemberId !== request.fromMemberId || task.status === 'done') return no('The task has changed since this request was sent.');
    if (request.kind !== 'help' && taskEditRight(s.me, task, s.members) !== 'full') return no(NOT_ALLOWED);
    if (request.kind === 'extension') {
      tasks = s.tasks.map((t) => (t.id === task.id ? { ...t, dueAt: request.proposedDue } : t));
    } else if (request.kind === 'handover') {
      owner = newOwnerId ?? request.proposedOwnerMemberId;
      if (!owner || owner === request.fromMemberId) return no('Choose someone else to take the task over.');
      if (!canCreateTask(s.me, owner, s.members, s.space)) return no('You cannot assign this task to that person.');
      tasks = s.tasks.map((t) => (t.id === task.id ? { ...t, ownerMemberId: owner } : t));
    }
  }
  const answered: TaskRequest = {
    ...request,
    status: approve ? 'approved' : 'declined',
    decidedByMemberId: s.me.id,
    decisionNote: trimmed,
    decidedAt: new Date().toISOString(),
    proposedOwnerMemberId: request.kind === 'handover' ? owner : null,
  };
  return { ok: true, snapshot: { ...s, tasks, requests: s.requests.map((r) => (r.id === id ? answered : r)) } };
}

export function withdrawRequest(s: SpaceSnapshot, id: string): Applied {
  const request = s.requests.find((r) => r.id === id);
  if (!request) return no('That request no longer exists.');
  if (request.status !== 'pending') return no('This request has already been answered.');
  if (request.fromMemberId !== s.me.id) return no('Only the person who asked can withdraw a request.');
  const withdrawn: TaskRequest = { ...request, status: 'withdrawn', decidedAt: new Date().toISOString() };
  return { ok: true, snapshot: { ...s, requests: s.requests.map((r) => (r.id === id ? withdrawn : r)) } };
}
