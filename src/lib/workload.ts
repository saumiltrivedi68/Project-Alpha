import { daysUntil } from './health';
import { isAncestor } from './permissions';
import type { Member, Task, TaskSize, TreeNode } from './types';

/*
 * Workload: who carries how much, so a head can share work out more evenly.
 * Everything here is counted from tasks the viewer may already read; it adds
 * no access. It counts only work recorded in Sangam.
 */

/** Open work counts by size, so one large task is not treated like one small one. */
export const SIZE_POINTS: Record<TaskSize, number> = { S: 1, M: 2, L: 3 };

/** How many weeks of finished work to show. */
export const HISTORY_WEEKS = 6;

/**
 * A flag is raised only in a group of at least this many people, so that a
 * team of two does not have one person called "far above average".
 */
export const MIN_GROUP_FOR_AVERAGE = 3;

export type LoadFlag = 'nothing' | 'heavy' | 'light';

export const FLAG_LABEL: Record<LoadFlag, string> = {
  nothing: 'Nothing open',
  heavy: 'Far above average',
  light: 'Room for more',
};

export const FLAG_HINT: Record<LoadFlag, string> = {
  nothing: 'No unfinished task is assigned to them right now.',
  heavy: 'Their open load is at least 1.75 times the team average and 3 points more.',
  light: 'Their open load is under half the team average.',
};

export interface PersonLoad {
  member: Member;
  open: number;
  /** Open tasks weighted by size. */
  points: number;
  overdue: number;
  blocked: number;
  /** Finished, all time. */
  done: number;
  /** Tasks finished per week, oldest first; the last entry is the 7 days ending today. */
  weeks: number[];
  flag: LoadFlag | null;
  /** Their open tasks, most urgent first, for handing work over. */
  openTasks: Task[];
}

export interface LoadGroup {
  /** The top-level team, or null for people not in a team. */
  id: string | null;
  name: string;
  people: PersonLoad[];
  /** Average open load across the people in this group. */
  average: number;
}

/** Coordinators, heads and sub-heads may see the people below them. Members may not. */
export function canSeeWorkload(me: Member): boolean {
  return me.role === 'coordinator' || me.role === 'head' || me.role === 'sub_head';
}

/** The people a viewer may compare: everyone for a coordinator, otherwise themselves and those below them. */
export function workloadPeople(me: Member, members: Member[]): Member[] {
  if (!canSeeWorkload(me)) return [];
  if (me.role === 'coordinator') return members;
  return members.filter((m) => m.id === me.id || isAncestor(members, me.id, m.id));
}

/** The top-level team a node sits in, as far up as the viewer can see. */
function topTeam(nodeId: string | null, nodes: Map<string, TreeNode>): TreeNode | null {
  let node = nodeId ? nodes.get(nodeId) : undefined;
  const seen = new Set<string>();
  while (node?.parentId && nodes.has(node.parentId) && !seen.has(node.id)) {
    seen.add(node.id);
    node = nodes.get(node.parentId);
  }
  return node ?? null;
}

/** Which week back (0 = the 7 days ending today) a date falls in, or null if outside the history. */
function weekIndex(dateIso: string, today: string): number | null {
  const ago = -daysUntil(dateIso.slice(0, 10), today);
  if (ago < 0) return null;
  const week = Math.floor(ago / 7);
  return week < HISTORY_WEEKS ? week : null;
}

const urgency = (a: Task, b: Task) =>
  Number(b.status === 'blocked') - Number(a.status === 'blocked') || (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999');

export function flagFor(person: { open: number; points: number }, average: number, groupSize: number): LoadFlag | null {
  if (person.open === 0) return 'nothing';
  if (groupSize < MIN_GROUP_FOR_AVERAGE) return null;
  if (person.points >= average * 1.75 && person.points >= average + 3) return 'heavy';
  if (average >= 3 && person.points < average / 2) return 'light';
  return null;
}

/**
 * Load per person, grouped by top-level team. `tasks` must be what the viewer
 * may read; `nodes` the teams they may see.
 */
export function workload(me: Member, members: Member[], nodes: TreeNode[], tasks: Task[], today: string): LoadGroup[] {
  const people = workloadPeople(me, members);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const groups = new Map<string, { id: string | null; name: string; sort: number; people: PersonLoad[] }>();

  for (const member of people) {
    const mine = tasks.filter((t) => t.ownerMemberId === member.id);
    const open = mine.filter((t) => t.status !== 'done');
    const weeks = Array.from({ length: HISTORY_WEEKS }, () => 0);
    for (const t of mine) {
      if (t.status !== 'done' || !t.doneAt) continue;
      const w = weekIndex(t.doneAt, today);
      if (w !== null) weeks[HISTORY_WEEKS - 1 - w] += 1;
    }
    const load: PersonLoad = {
      member,
      open: open.length,
      points: open.reduce((n, t) => n + SIZE_POINTS[t.size], 0),
      overdue: open.filter((t) => t.dueAt && daysUntil(t.dueAt, today) < 0).length,
      blocked: open.filter((t) => t.status === 'blocked').length,
      done: mine.length - open.length,
      weeks,
      flag: null,
      openTasks: [...open].sort(urgency),
    };
    const team = topTeam(member.nodeId, nodeById);
    const key = team?.id ?? '';
    const group = groups.get(key) ?? { id: team?.id ?? null, name: team?.name ?? 'Not in a team', sort: team?.sort ?? Infinity, people: [] };
    group.people.push(load);
    groups.set(key, group);
  }

  return [...groups.values()]
    .sort((a, b) => a.sort - b.sort)
    .map((g) => {
      const average = g.people.reduce((n, p) => n + p.points, 0) / g.people.length;
      // A coordinator runs the event rather than owning tasks, so they are listed but never flagged.
      const flagged = g.people.map((p) => ({ ...p, flag: p.member.role === 'coordinator' ? null : flagFor(p, average, g.people.length) }));
      flagged.sort((a, b) => b.points - a.points || a.member.name.localeCompare(b.member.name));
      return { id: g.id, name: g.name, people: flagged, average };
    });
}
