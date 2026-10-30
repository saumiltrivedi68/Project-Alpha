import type { SpaceSnapshot } from './snapshot';
import type { Member, TaskStatus } from './types';
import { readableTasks } from './views';

/*
 * The activity feed: entries written by the database (0008_activity.sql), as
 * sentences. The demo works out a similar feed from its sample data.
 */

export type ActivityKind = 'task_added' | 'status' | 'reassigned' | 'due_moved' | 'team_added' | 'joined' | 'request_answered';

export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  actorMemberId: string | null;
  taskId: string | null;
  nodeId: string | null;
  subjectMemberId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

/** A line of the feed: who, what they did, and the task it links to. */
export interface ActivityLine {
  who: string;
  /** Text before the linked title, and after it. */
  before: string;
  title: string | null;
  after: string;
  taskId: string | null;
}

const STATUS_WORD: Record<TaskStatus, string> = { todo: 'to do', doing: 'in progress', done: 'done', blocked: 'blocked' };
const REQUEST_WORD: Record<string, string> = { extension: 'more time', help: 'help', handover: 'a hand-over' };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function day(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function describeActivity(e: ActivityEntry, members: Member[], meId: string): ActivityLine {
  const name = (id: string | null) => (id === meId ? 'You' : (members.find((m) => m.id === id)?.name ?? 'Someone'));
  const possessive = (id: string | null) => (id === meId ? 'your' : `${name(id)}’s`);
  const who = name(e.actorMemberId);
  const title = str(e.detail.title) || null;
  const line = (before: string, after = ''): ActivityLine => ({ who, before, title, after, taskId: e.taskId });
  switch (e.kind) {
    case 'task_added':
      return line('added', e.detail.open ? ' to the open board' : e.subjectMemberId && e.subjectMemberId !== e.actorMemberId ? ` for ${name(e.subjectMemberId)}` : '');
    case 'status': {
      const to = str(e.detail.to) as TaskStatus;
      const reason = str(e.detail.reason);
      return line('marked', ` ${STATUS_WORD[to] ?? to}${to === 'blocked' && reason ? `: “${reason}”` : ''}`);
    }
    case 'reassigned':
      return e.detail.claimed ? line('claimed') : line('gave', ` to ${e.subjectMemberId ? name(e.subjectMemberId) : 'nobody'}`);
    case 'due_moved':
      return line('moved', e.detail.to ? ` to ${day(str(e.detail.to))}` : ' to no date');
    case 'team_added':
      return { who, before: `added the team ${str(e.detail.name)}`, title: null, after: '', taskId: null };
    case 'joined':
      return { who: name(e.subjectMemberId), before: 'joined the space', title: null, after: '', taskId: null };
    case 'request_answered':
      return line(
        `${e.detail.answer === 'approved' ? 'approved' : 'declined'} ${possessive(e.subjectMemberId)} request for ${REQUEST_WORD[str(e.detail.request)] ?? 'a change'} on`,
      );
  }
}

/** The demo's feed, worked out from the sample data, limited to what the viewer may read. */
export function demoActivity(s: SpaceSnapshot): ActivityEntry[] {
  const readable = new Map(readableTasks(s).map((t) => [t.id, t]));
  const out: ActivityEntry[] = [];
  const at = (date: string, time: string) => `${date}T${time}+05:30`;
  for (const t of readable.values()) {
    if (t.status === 'done' && t.doneAt) {
      out.push({ id: `done-${t.id}`, kind: 'status', actorMemberId: t.ownerMemberId, taskId: t.id, nodeId: null, subjectMemberId: null, detail: { title: t.title, from: 'doing', to: 'done' }, createdAt: at(t.doneAt.slice(0, 10), '18:10:00') });
    }
    if (t.status === 'blocked') {
      const date = new Date(Date.parse(`${s.today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
      out.push({ id: `blocked-${t.id}`, kind: 'status', actorMemberId: t.ownerMemberId, taskId: t.id, nodeId: null, subjectMemberId: null, detail: { title: t.title, from: 'doing', to: 'blocked', reason: t.blockedReason }, createdAt: at(date, '11:40:00') });
    }
  }
  for (const r of s.requests) {
    const t = readable.get(r.taskId);
    if (!t || !r.decidedAt || (r.status !== 'approved' && r.status !== 'declined')) continue;
    out.push({ id: `answer-${r.id}`, kind: 'request_answered', actorMemberId: r.decidedByMemberId, taskId: r.taskId, nodeId: null, subjectMemberId: r.fromMemberId, detail: { title: t.title, request: r.kind, answer: r.status }, createdAt: r.decidedAt });
  }
  const newest = s.members.at(-1);
  if (newest) {
    const date = new Date(Date.parse(`${s.today}T00:00:00Z`) - 2 * 864e5).toISOString().slice(0, 10);
    out.push({ id: `joined-${newest.id}`, kind: 'joined', actorMemberId: null, taskId: null, nodeId: null, subjectMemberId: newest.id, detail: {}, createdAt: at(date, '20:05:00') });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 80);
}
