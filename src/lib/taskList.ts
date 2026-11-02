import { daysUntil } from './health';
import { fold } from './search';
import { descendantIds, pathTo } from './tree';
import type { Member, Task, TaskStatus, TreeNode } from './types';

/*
 * The Tasks view: every task a person may read, narrowed by a quick preset,
 * a team, a person and some text, then grouped or laid out on a calendar.
 * Pure functions, so the rules are tested without a browser.
 */

export type Preset = 'open' | 'mine' | 'overdue' | 'blocked' | 'week' | 'done' | 'all';

export const PRESET_LABEL: Record<Preset, string> = {
  open: 'All open',
  mine: 'Mine',
  overdue: 'Overdue',
  blocked: 'Blocked',
  week: 'Due this week',
  done: 'Done',
  all: 'Everything',
};

export const PRESETS: Preset[] = ['open', 'mine', 'overdue', 'blocked', 'week', 'done', 'all'];

/** `board` means unowned work on the open board; `none` means unowned and not on the board. */
export type OwnerFilter = string | 'board' | 'none' | null;

export interface TaskFilter {
  preset: Preset;
  /** A team; its sub-teams are included. */
  teamId: string | null;
  ownerId: OwnerFilter;
  text: string;
}

export const DEFAULT_FILTER: TaskFilter = { preset: 'open', teamId: null, ownerId: null, text: '' };

export type GroupBy = 'due' | 'team' | 'owner' | 'status' | 'none';

export const GROUP_LABEL: Record<GroupBy, string> = {
  due: 'Due date',
  team: 'Team',
  owner: 'Person',
  status: 'Status',
  none: 'No grouping',
};

const isLate = (t: Task, today: string) => t.status !== 'done' && t.dueAt !== null && daysUntil(t.dueAt, today) < 0;

function matchesPreset(t: Task, preset: Preset, meId: string, today: string): boolean {
  switch (preset) {
    case 'open':
      return t.status !== 'done';
    case 'mine':
      return t.ownerMemberId === meId && t.status !== 'done';
    case 'overdue':
      return isLate(t, today);
    case 'blocked':
      return t.status === 'blocked';
    case 'week':
      return t.status !== 'done' && t.dueAt !== null && daysUntil(t.dueAt, today) >= 0 && daysUntil(t.dueAt, today) <= 7;
    case 'done':
      return t.status === 'done';
    case 'all':
      return true;
  }
}

function matchesOwner(t: Task, owner: OwnerFilter): boolean {
  if (owner === null) return true;
  if (owner === 'board') return t.ownerMemberId === null && t.openToClaim;
  if (owner === 'none') return t.ownerMemberId === null && !t.openToClaim;
  return t.ownerMemberId === owner;
}

/** Soonest due first, undated last; blocked work leads on the same day; then by title. */
export function compareTasks(a: Task, b: Task): number {
  return (
    (a.dueAt ?? '9999-99-99').localeCompare(b.dueAt ?? '9999-99-99') ||
    Number(b.status === 'blocked') - Number(a.status === 'blocked') ||
    a.title.localeCompare(b.title)
  );
}

export function filterTasks(
  tasks: Task[],
  filter: TaskFilter,
  ctx: { nodes: TreeNode[]; members: Member[]; meId: string; today: string },
): Task[] {
  const inTeam = filter.teamId ? new Set([filter.teamId, ...descendantIds(ctx.nodes, filter.teamId)]) : null;
  const words = fold(filter.text).split(' ').filter(Boolean);
  const name = new Map(ctx.members.map((m) => [m.id, m.name]));
  const team = (id: string) =>
    pathTo(ctx.nodes, id)
      .map((n) => n.name)
      .join(' ');
  return tasks
    .filter((t) => matchesPreset(t, filter.preset, ctx.meId, ctx.today))
    .filter((t) => !inTeam || inTeam.has(t.nodeId))
    .filter((t) => matchesOwner(t, filter.ownerId))
    .filter((t) => {
      if (words.length === 0) return true;
      const hay = fold([t.title, t.notes ?? '', t.blockedReason ?? '', team(t.nodeId), t.ownerMemberId ? (name.get(t.ownerMemberId) ?? '') : ''].join(' '));
      return words.every((w) => hay.includes(w));
    })
    .sort(compareTasks);
}

export interface TaskGroup {
  key: string;
  label: string;
  /** Shown in red, for the overdue group. */
  alert?: boolean;
  tasks: Task[];
}

type DueBucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'undated' | 'done';
const DUE_ORDER: DueBucket[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'undated', 'done'];
const DUE_LABEL: Record<DueBucket, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  later: 'Later',
  undated: 'No due date',
  done: 'Done',
};

function dueBucket(t: Task, today: string): DueBucket {
  if (t.status === 'done') return 'done';
  if (!t.dueAt) return 'undated';
  const left = daysUntil(t.dueAt, today);
  if (left < 0) return 'overdue';
  if (left === 0) return 'today';
  if (left === 1) return 'tomorrow';
  if (left <= 7) return 'week';
  return 'later';
}

const STATUS_ORDER: TaskStatus[] = ['blocked', 'doing', 'todo', 'done'];
const STATUS_LABEL: Record<TaskStatus, string> = { blocked: 'Blocked', doing: 'Doing', todo: 'To do', done: 'Done' };

/** Groups in a sensible order; tasks inside keep the order they came in (sorted by `filterTasks`). */
export function groupTasks(
  tasks: Task[],
  by: GroupBy,
  ctx: { nodes: TreeNode[]; members: Member[]; meId: string; today: string },
): TaskGroup[] {
  if (by === 'none') return tasks.length ? [{ key: 'all', label: 'All tasks', tasks }] : [];

  const groups = new Map<string, TaskGroup>();
  const add = (key: string, label: string, t: Task, alert = false) => {
    const g = groups.get(key) ?? { key, label, tasks: [], ...(alert ? { alert } : {}) };
    g.tasks.push(t);
    groups.set(key, g);
  };

  if (by === 'due') {
    for (const t of tasks) {
      const b = dueBucket(t, ctx.today);
      add(b, DUE_LABEL[b], t, b === 'overdue');
    }
    return DUE_ORDER.flatMap((b) => (groups.has(b) ? [groups.get(b)!] : []));
  }

  if (by === 'status') {
    for (const t of tasks) add(t.status, STATUS_LABEL[t.status], t);
    return STATUS_ORDER.flatMap((s) => (groups.has(s) ? [groups.get(s)!] : []));
  }

  if (by === 'team') {
    // By the top-level team, so a fest reads as its big teams; the row shows the sub-team.
    const byId = new Map(ctx.nodes.map((n) => [n.id, n]));
    const order = new Map<string, number>();
    ctx.nodes
      .filter((n) => n.parentId === null)
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
      .forEach((n, i) => order.set(n.id, i));
    for (const t of tasks) {
      const top = pathTo(ctx.nodes, t.nodeId)[0];
      if (top) add(top.id, top.name, t);
      else add('elsewhere', byId.has(t.nodeId) ? 'Other' : 'Teams you do not see', t);
    }
    return [...groups.values()].sort((a, b) => (order.get(a.key) ?? 999) - (order.get(b.key) ?? 999) || a.label.localeCompare(b.label));
  }

  // by owner: me first, then people by name, then the open board, then unassigned.
  const name = new Map(ctx.members.map((m) => [m.id, m.name]));
  for (const t of tasks) {
    if (t.ownerMemberId) add(t.ownerMemberId, t.ownerMemberId === ctx.meId ? 'You' : (name.get(t.ownerMemberId) ?? 'Someone'), t);
    else if (t.openToClaim) add('board', 'Open board', t);
    else add('none', 'Nobody yet', t);
  }
  const rank = (g: TaskGroup) => (g.key === ctx.meId ? 0 : g.key === 'board' ? 2 : g.key === 'none' ? 3 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

/* ---------- dates ---------- */

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return [y, m, d];
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = parts(iso);
  return toIso(new Date(Date.UTC(y, m - 1, d + days)));
}

/** 0 for Monday … 6 for Sunday. */
export function weekday(iso: string): number {
  const [y, m, d] = parts(iso);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** "2026-11" for a date. */
export const monthOf = (iso: string) => iso.slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m - 1 + by, 1))).slice(0, 7);
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** Weeks of a month, Monday first, padded with the days around it so every week has seven. */
export function calendarWeeks(month: string): CalendarDay[][] {
  const first = `${month}-01`;
  let day = addDays(first, -weekday(first));
  const weeks: CalendarDay[][] = [];
  do {
    const week: CalendarDay[] = [];
    for (let i = 0; i < 7; i++) {
      week.push({ iso: day, day: parts(day)[2], inMonth: monthOf(day) === month });
      day = addDays(day, 1);
    }
    weeks.push(week);
  } while (monthOf(day) === month);
  return weeks;
}

/** Tasks with a due date, by that date. */
export function byDueDay(tasks: Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.dueAt) continue;
    const key = t.dueAt.slice(0, 10);
    map.set(key, [...(map.get(key) ?? []), t]);
  }
  for (const list of map.values()) list.sort(compareTasks);
  return map;
}

/** Quick picks for a due date. "Day before the event" only when the event is at least two days away. */
export function dueChoices(today: string, eventDate: string | null): { label: string; iso: string }[] {
  const toMonday = (7 - weekday(today)) % 7 || 7;
  const choices = [
    { label: 'Today', iso: today },
    { label: 'Tomorrow', iso: addDays(today, 1) },
    { label: 'In 3 days', iso: addDays(today, 3) },
    { label: 'Next Monday', iso: addDays(today, toMonday) },
    { label: 'In 2 weeks', iso: addDays(today, 14) },
  ];
  if (eventDate && daysUntil(eventDate, today) >= 2) choices.push({ label: 'Day before the event', iso: addDays(eventDate, -1) });
  return choices;
}
