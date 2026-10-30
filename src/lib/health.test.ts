import { describe, expect, it } from 'vitest';
import { daysUntil, needsAttention, rollUp, taskHealth, worst } from './health';
import type { NodeDependency, Task, TreeNode } from './types';

const TODAY = '2026-10-30';

const node = (id: string, parentId: string | null = null): TreeNode => ({
  id,
  spaceId: 's',
  parentId,
  name: id,
  headMemberId: null,
  sort: 0,
});

let counter = 0;
const task = (over: Partial<Task> = {}): Task => ({
  id: `t${(counter += 1)}`,
  spaceId: 's',
  nodeId: 'a',
  title: 'task',
  notes: null,
  ownerMemberId: null,
  createdByMemberId: null,
  size: 'M',
  status: 'todo',
  dueAt: null,
  blockedReason: null,
  openToClaim: false,
  doneAt: null,
  ...over,
});

const dep = (nodeId: string, waitsOnNodeId: string): NodeDependency => ({
  id: `${nodeId}-${waitsOnNodeId}`,
  spaceId: 's',
  nodeId,
  waitsOnNodeId,
  note: null,
});

describe('daysUntil', () => {
  it('counts whole days, negative when overdue', () => {
    expect(daysUntil('2026-11-08', TODAY)).toBe(9);
    expect(daysUntil('2026-10-30', TODAY)).toBe(0);
    expect(daysUntil('2026-10-28', TODAY)).toBe(-2);
  });
  it('crosses month and year boundaries', () => {
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1);
  });
});

describe('worst', () => {
  it('orders ok < risk < blocked', () => {
    expect(worst('ok', 'risk')).toBe('risk');
    expect(worst('blocked', 'risk')).toBe('blocked');
    expect(worst('ok', 'ok')).toBe('ok');
  });
});

describe('taskHealth', () => {
  it('ignores finished tasks, even overdue ones', () => {
    expect(taskHealth(task({ status: 'done', dueAt: '2026-10-01' }), TODAY)).toBeNull();
  });
  it('treats a blocked task as blocked', () => {
    expect(taskHealth(task({ status: 'blocked' }), TODAY)).toBe('blocked');
  });
  it('flags an overdue open task as at risk', () => {
    expect(taskHealth(task({ status: 'doing', dueAt: '2026-10-29' }), TODAY)).toBe('risk');
  });
  it('flags an unstarted task due inside the window, but not a started one', () => {
    expect(taskHealth(task({ status: 'todo', dueAt: '2026-11-01' }), TODAY)).toBe('risk');
    expect(taskHealth(task({ status: 'doing', dueAt: '2026-11-01' }), TODAY)).toBe('ok');
  });
  it('leaves distant or undated tasks ok', () => {
    expect(taskHealth(task({ dueAt: '2026-12-01' }), TODAY)).toBe('ok');
    expect(taskHealth(task(), TODAY)).toBe('ok');
  });
});

describe('rollUp', () => {
  const nodes = [node('event-team'), node('a', 'event-team'), node('b', 'event-team')];

  it('takes the worst health of anything below a node', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'blocked' }),
      task({ nodeId: 'b', status: 'doing' }),
    ];
    const r = rollUp(nodes, tasks, [], TODAY);
    expect(r.get('a')?.health).toBe('blocked');
    expect(r.get('b')?.health).toBe('ok');
    expect(r.get('event-team')?.health).toBe('blocked');
    expect(r.get('event-team')?.ownHealth).toBe('ok');
  });

  it('sums done, total, overdue and blocked counts up the tree', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'done' }),
      task({ nodeId: 'a', status: 'doing', dueAt: '2026-10-20' }),
      task({ nodeId: 'b', status: 'blocked' }),
      task({ nodeId: 'b', status: 'done' }),
    ];
    const top = rollUp(nodes, tasks, [], TODAY).get('event-team');
    expect(top).toMatchObject({ done: 2, total: 4, overdue: 1, blocked: 1 });
  });

  it('splits tasks by state, counting a late blocked task once, as blocked', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'done', dueAt: '2026-10-01' }),
      task({ nodeId: 'a', status: 'blocked', dueAt: '2026-10-20' }),
      task({ nodeId: 'b', status: 'doing', dueAt: '2026-10-29' }),
      task({ nodeId: 'b', status: 'todo', dueAt: '2026-11-20' }),
      task({ nodeId: 'b', status: 'todo' }),
    ];
    const r = rollUp(nodes, tasks, [], TODAY);
    expect(r.get('a')?.mix).toEqual({ done: 1, blocked: 1, overdue: 0, open: 0 });
    expect(r.get('b')?.mix).toEqual({ done: 0, blocked: 0, overdue: 1, open: 2 });
    expect(r.get('event-team')?.mix).toEqual({ done: 1, blocked: 1, overdue: 1, open: 2 });
  });

  it('reports ok for a node with only finished work', () => {
    const tasks = [task({ nodeId: 'a', status: 'done', dueAt: '2026-10-01' })];
    expect(rollUp(nodes, tasks, [], TODAY).get('a')?.health).toBe('ok');
  });

  it('puts a node at risk when it waits on a blocked node and still has open work', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'todo' }),
      task({ nodeId: 'b', status: 'blocked' }),
    ];
    const r = rollUp(nodes, tasks, [dep('a', 'b')], TODAY);
    expect(r.get('a')?.health).toBe('risk');
    expect(r.get('a')?.waitingOn).toEqual(['b']);
    // The risk reaches the parent as well.
    expect(r.get('event-team')?.health).toBe('blocked');
  });

  it('does not penalise a node that has finished everything', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'done' }),
      task({ nodeId: 'b', status: 'blocked' }),
    ];
    expect(rollUp(nodes, tasks, [dep('a', 'b')], TODAY).get('a')?.health).toBe('ok');
  });

  it('is not made worse by waiting on a node that is only at risk', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'todo' }),
      task({ nodeId: 'b', status: 'doing', dueAt: '2026-10-01' }),
    ];
    expect(rollUp(nodes, tasks, [dep('a', 'b')], TODAY).get('a')?.health).toBe('ok');
  });

  it('survives a dependency cycle', () => {
    const tasks = [
      task({ nodeId: 'a', status: 'blocked' }),
      task({ nodeId: 'b', status: 'blocked' }),
    ];
    const r = rollUp(nodes, tasks, [dep('a', 'b'), dep('b', 'a')], TODAY);
    expect(r.get('a')?.health).toBe('blocked');
    expect(r.get('b')?.health).toBe('blocked');
  });

  it('treats nodes whose parent is not in the list as roots', () => {
    const visibleOnly = [node('a', 'hidden-parent')];
    const r = rollUp(visibleOnly, [task({ nodeId: 'a', status: 'blocked' })], [], TODAY);
    expect(r.get('a')?.health).toBe('blocked');
  });
});

describe('needsAttention', () => {
  it('lists blocked and at-risk tasks, closest deadline first, undated last', () => {
    const tasks = [
      task({ id: 'far', status: 'blocked', dueAt: '2026-11-20' }),
      task({ id: 'overdue', status: 'doing', dueAt: '2026-10-28' }),
      task({ id: 'undated', status: 'blocked' }),
      task({ id: 'fine', status: 'doing', dueAt: '2026-12-31' }),
      task({ id: 'done', status: 'done', dueAt: '2026-10-01' }),
      task({ id: 'soon', status: 'blocked', dueAt: '2026-11-08' }),
    ];
    const ids = needsAttention(tasks, TODAY).map((i) => i.task.id);
    expect(ids).toEqual(['overdue', 'soon', 'far', 'undated']);
  });

  it('puts blocked before at-risk when deadlines tie', () => {
    const tasks = [
      task({ id: 'risk', status: 'todo', dueAt: '2026-11-01' }),
      task({ id: 'blocked', status: 'blocked', dueAt: '2026-11-01' }),
    ];
    expect(needsAttention(tasks, TODAY).map((i) => i.task.id)).toEqual(['blocked', 'risk']);
  });
});
