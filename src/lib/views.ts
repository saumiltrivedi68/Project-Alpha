import { daysUntil } from './health';
import { canSeeFullTree, visibleNodeIds } from './permissions';
import type { SpaceSnapshot } from './snapshot';
import type { Task } from './types';

/**
 * Tasks a person may read, mirroring the database's tasks_select rule: in a
 * team they can see, owned by them, or open for anyone to claim. A real
 * snapshot already holds only these; the demo holds everything, so it filters.
 */
export function readableTasks(s: SpaceSnapshot): Task[] {
  if (canSeeFullTree(s.me, s.space)) return s.tasks;
  const visible = visibleNodeIds(s.me, s.space, s.nodes);
  return s.tasks.filter((t) => visible.has(t.nodeId) || t.ownerMemberId === s.me.id || t.openToClaim);
}

export type DayGroup = 'overdue' | 'today' | 'week' | 'later' | 'undated';

export const DAY_GROUP_LABEL: Record<DayGroup, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  week: 'This week',
  later: 'Later',
  undated: 'No due date',
};

/** "My day": the person's own unfinished tasks, soonest first, grouped by how soon. Blocked work leads within a group. */
export function myDay(tasks: Task[], meId: string, today: string): { group: DayGroup; tasks: Task[] }[] {
  const mine = tasks.filter((t) => t.ownerMemberId === meId && t.status !== 'done');
  const groupOf = (t: Task): DayGroup => {
    if (!t.dueAt) return 'undated';
    const left = daysUntil(t.dueAt, today);
    if (left < 0) return 'overdue';
    if (left === 0) return 'today';
    if (left <= 7) return 'week';
    return 'later';
  };
  const order: DayGroup[] = ['overdue', 'today', 'week', 'later', 'undated'];
  return order
    .map((group) => ({
      group,
      tasks: mine
        .filter((t) => groupOf(t) === group)
        .sort(
          (a, b) =>
            (a.dueAt ?? '').localeCompare(b.dueAt ?? '') ||
            Number(b.status === 'blocked') - Number(a.status === 'blocked') ||
            a.title.localeCompare(b.title),
        ),
    }))
    .filter((g) => g.tasks.length > 0);
}

/** Unowned work anyone may claim, soonest due first, undated last. */
export function openBoard(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => t.openToClaim && t.ownerMemberId === null && t.status !== 'done')
    .sort((a, b) => {
      if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt) || a.title.localeCompare(b.title);
      if (a.dueAt) return -1;
      if (b.dueAt) return 1;
      return a.title.localeCompare(b.title);
    });
}

/** "2/5" ticked items and the number of files on a task, for compact rows. */
export function taskExtras(s: Pick<SpaceSnapshot, 'checklist' | 'attachments'>, taskId: string) {
  const items = s.checklist.filter((c) => c.taskId === taskId);
  return {
    checked: items.filter((c) => c.done).length,
    items: items.length,
    files: s.attachments.filter((a) => a.taskId === taskId).length,
  };
}

/** "1.2 MB", "340 KB". */
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
