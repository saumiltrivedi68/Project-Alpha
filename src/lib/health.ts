import type { Health, NodeDependency, Task, TreeNode } from './types';

/** An unstarted task due within this many days counts as at risk. */
export const RISK_WINDOW_DAYS = 3;

const RANK: Record<Health, number> = { ok: 0, risk: 1, blocked: 2 };

export function worst(a: Health, b: Health): Health {
  return RANK[b] > RANK[a] ? b : a;
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Whole days from `todayIso` to `dueIso`. Negative means overdue. */
export function daysUntil(dueIso: string, todayIso: string): number {
  return dayNumber(dueIso) - dayNumber(todayIso);
}

/** Health of one task. Finished tasks do not count, so they return null. */
export function taskHealth(
  task: Task,
  today: string,
  windowDays: number = RISK_WINDOW_DAYS,
): Health | null {
  if (task.status === 'done') return null;
  if (task.status === 'blocked') return 'blocked';
  if (task.dueAt) {
    const left = daysUntil(task.dueAt, today);
    if (left < 0) return 'risk';
    if (left <= windowDays && task.status === 'todo') return 'risk';
  }
  return 'ok';
}

/**
 * How a set of tasks splits up, each task counted once: blocked wins over
 * overdue, and overdue means late and not blocked.
 */
export interface TaskMix {
  done: number;
  blocked: number;
  overdue: number;
  open: number;
}

export function emptyMix(): TaskMix {
  return { done: 0, blocked: 0, overdue: 0, open: 0 };
}

export function mixOf(task: Task, today: string): keyof TaskMix {
  if (task.status === 'done') return 'done';
  if (task.status === 'blocked') return 'blocked';
  if (task.dueAt && daysUntil(task.dueAt, today) < 0) return 'overdue';
  return 'open';
}

export interface NodeSummary {
  id: string;
  /** Health after rolling up children and applying dependencies. */
  health: Health;
  /** Health from tasks attached directly to this node. */
  ownHealth: Health;
  done: number;
  total: number;
  overdue: number;
  blocked: number;
  /** Ids of nodes this one waits on. */
  waitingOn: string[];
  /** Every task here and below, split by state. */
  mix: TaskMix;
}

/**
 * Rolls task health up the tree. A node takes the worst health of its own
 * tasks and everything below it. A node that waits on a blocked node, and
 * still has open work, is at least at risk. Dependencies are judged on the
 * blocked node's own roll-up before dependencies, so cycles cannot loop.
 */
export function rollUp(
  nodes: TreeNode[],
  tasks: Task[],
  deps: NodeDependency[],
  today: string,
  windowDays: number = RISK_WINDOW_DAYS,
): Map<string, NodeSummary> {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string, TreeNode[]>();
  const roots: TreeNode[] = [];
  for (const n of nodes) {
    if (n.parentId && ids.has(n.parentId)) {
      const list = children.get(n.parentId) ?? [];
      list.push(n);
      children.set(n.parentId, list);
    } else {
      roots.push(n);
    }
  }

  const tasksByNode = new Map<string, Task[]>();
  for (const t of tasks) {
    const list = tasksByNode.get(t.nodeId) ?? [];
    list.push(t);
    tasksByNode.set(t.nodeId, list);
  }

  const waitingOn = new Map<string, string[]>();
  for (const d of deps) {
    const list = waitingOn.get(d.nodeId) ?? [];
    list.push(d.waitsOnNodeId);
    waitingOn.set(d.nodeId, list);
  }

  const run = (extraRisk: Set<string>): Map<string, NodeSummary> => {
    const out = new Map<string, NodeSummary>();

    const visit = (node: TreeNode, path: Set<string>): NodeSummary => {
      const own = tasksByNode.get(node.id) ?? [];
      let ownHealth: Health = 'ok';
      let done = 0;
      let overdue = 0;
      let blocked = 0;
      const mix = emptyMix();
      for (const t of own) {
        mix[mixOf(t, today)] += 1;
        if (t.status === 'done') done += 1;
        if (t.status === 'blocked') blocked += 1;
        if (t.status !== 'done' && t.dueAt && daysUntil(t.dueAt, today) < 0) overdue += 1;
        const h = taskHealth(t, today, windowDays);
        if (h) ownHealth = worst(ownHealth, h);
      }
      if (extraRisk.has(node.id)) ownHealth = worst(ownHealth, 'risk');

      const summary: NodeSummary = {
        id: node.id,
        ownHealth,
        health: ownHealth,
        done,
        total: own.length,
        overdue,
        blocked,
        waitingOn: waitingOn.get(node.id) ?? [],
        mix,
      };

      const nextPath = new Set(path).add(node.id);
      for (const child of children.get(node.id) ?? []) {
        if (nextPath.has(child.id)) continue;
        const c = visit(child, nextPath);
        summary.health = worst(summary.health, c.health);
        summary.done += c.done;
        summary.total += c.total;
        summary.overdue += c.overdue;
        summary.blocked += c.blocked;
        for (const k of Object.keys(mix) as (keyof TaskMix)[]) mix[k] += c.mix[k];
      }
      out.set(node.id, summary);
      return summary;
    };

    for (const root of roots) visit(root, new Set());
    return out;
  };

  const raw = run(new Set());
  const extra = new Set<string>();
  for (const d of deps) {
    const target = raw.get(d.waitsOnNodeId);
    const waiter = raw.get(d.nodeId);
    if (target && waiter && target.health === 'blocked' && waiter.done < waiter.total) {
      extra.add(d.nodeId);
    }
  }
  return extra.size > 0 ? run(extra) : raw;
}

export interface AttentionItem {
  task: Task;
  health: Health;
  /** Days to the due date, negative if overdue, null when undated. */
  daysLeft: number | null;
}

/** Tasks that are blocked or at risk, closest deadline first. */
export function needsAttention(
  tasks: Task[],
  today: string,
  windowDays: number = RISK_WINDOW_DAYS,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const task of tasks) {
    const health = taskHealth(task, today, windowDays);
    if (health === null || health === 'ok') continue;
    items.push({
      task,
      health,
      daysLeft: task.dueAt ? daysUntil(task.dueAt, today) : null,
    });
  }
  items.sort((a, b) => {
    if (a.daysLeft === null && b.daysLeft === null) return RANK[b.health] - RANK[a.health];
    if (a.daysLeft === null) return 1;
    if (b.daysLeft === null) return -1;
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    return RANK[b.health] - RANK[a.health];
  });
  return items;
}
