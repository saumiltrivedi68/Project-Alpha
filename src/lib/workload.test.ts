import { describe, expect, it } from 'vitest';
import type { Member, Role, Task, TaskSize, TaskStatus, TreeNode } from './types';
import { canSeeWorkload, flagFor, HISTORY_WEEKS, workload, workloadPeople } from './workload';

const TODAY = '2026-10-30';
const member = (id: string, role: Role, parent: string | null, nodeId: string | null): Member => ({
  id, spaceId: 's', userId: null, name: id.toUpperCase(), role, parentMemberId: parent, nodeId,
});
const node = (id: string, parentId: string | null, sort: number): TreeNode => ({ id, spaceId: 's', parentId, name: `Team ${id}`, headMemberId: null, sort });
let n = 0;
const task = (owner: string | null, status: TaskStatus = 'todo', size: TaskSize = 'M', extra: Partial<Task> = {}): Task => ({
  id: `t${(n += 1)}`, spaceId: 's', nodeId: 'a1', title: `Task ${n}`, notes: null, ownerMemberId: owner, createdByMemberId: null,
  size, status, dueAt: null, blockedReason: null, openToClaim: false, doneAt: null, ...extra,
});

// C coordinates; HA heads A, SA heads sub-team A1 with M1..M3 below; HB heads B with MB.
const members = [
  member('c', 'coordinator', null, null),
  member('ha', 'head', 'c', 'a'),
  member('sa', 'sub_head', 'ha', 'a1'),
  member('m1', 'member', 'sa', 'a1'),
  member('m2', 'member', 'sa', 'a1'),
  member('m3', 'member', 'sa', 'a1'),
  member('hb', 'head', 'c', 'b'),
  member('mb', 'member', 'hb', 'b'),
];
const nodes = [node('a', null, 1), node('a1', 'a', 2), node('b', null, 3)];

describe('who sees workload', () => {
  it('is for coordinators, heads and sub-heads, and covers only the people below them', () => {
    expect(members.filter(canSeeWorkload).map((m) => m.id)).toEqual(['c', 'ha', 'sa', 'hb']);
    expect(workloadPeople(members[0], members)).toHaveLength(members.length);
    expect(workloadPeople(members[1], members).map((m) => m.id)).toEqual(['ha', 'sa', 'm1', 'm2', 'm3']);
    expect(workloadPeople(members[2], members).map((m) => m.id)).toEqual(['sa', 'm1', 'm2', 'm3']);
    expect(workloadPeople(members[3], members)).toEqual([]);
  });
});

describe('counting', () => {
  it('counts open, size-weighted load, overdue, blocked and done per person', () => {
    const tasks = [
      task('m1', 'todo', 'L', { dueAt: '2026-10-28' }),
      task('m1', 'blocked', 'S', { blockedReason: 'x' }),
      task('m1', 'done', 'M', { doneAt: '2026-10-29T10:00:00Z' }),
      task('m2', 'doing', 'M', { dueAt: '2026-10-30' }),
    ];
    const [a] = workload(members[2], members, nodes, tasks, TODAY);
    const m1 = a.people.find((p) => p.member.id === 'm1')!;
    expect(m1).toMatchObject({ open: 2, points: 4, overdue: 1, blocked: 1, done: 1 });
    expect(m1.openTasks[0].status).toBe('blocked');
    // Due today is not overdue.
    expect(a.people.find((p) => p.member.id === 'm2')!.overdue).toBe(0);
  });

  it('puts finished work in the right week, oldest first, and drops older work', () => {
    const tasks = [
      task('m1', 'done', 'M', { doneAt: '2026-10-30' }), // this week
      task('m1', 'done', 'M', { doneAt: '2026-10-24' }), // 6 days ago: this week
      task('m1', 'done', 'M', { doneAt: '2026-10-23' }), // 7 days ago: last week
      task('m1', 'done', 'M', { doneAt: '2026-09-10' }), // too old to show
      task('m1', 'done', 'M', { doneAt: '2026-10-31' }), // ahead of today (a clock out of step): not in any week
    ];
    const m1 = workload(members[2], members, nodes, tasks, TODAY)[0].people.find((p) => p.member.id === 'm1')!;
    expect(m1.weeks).toHaveLength(HISTORY_WEEKS);
    expect(m1.weeks.slice(-2)).toEqual([1, 2]);
    expect(m1.weeks.reduce((x, y) => x + y)).toBe(3);
    expect(m1.done).toBe(5);
  });

  it('groups people by top-level team, keeps the tree order, and lists the coordinator unflagged', () => {
    const groups = workload(members[0], members, nodes, [task('ha')], TODAY);
    expect(groups.map((g) => g.name)).toEqual(['Team a', 'Team b', 'Not in a team']);
    expect(groups[0].people).toHaveLength(5);
    expect(groups[2].people[0]).toMatchObject({ flag: null, open: 0 });
  });

  it('ignores tasks nobody owns', () => {
    const groups = workload(members[2], members, nodes, [task(null), task(null)], TODAY);
    expect(groups[0].people.every((p) => p.open === 0)).toBe(true);
  });
});

describe('flags', () => {
  it('flags nothing open, far above and room for more, by the stated rule', () => {
    expect(flagFor({ open: 0, points: 0 }, 4, 5)).toBe('nothing');
    expect(flagFor({ open: 4, points: 8 }, 4, 5)).toBe('heavy'); // 2x and +4
    expect(flagFor({ open: 3, points: 6 }, 4, 5)).toBe(null); // 1.5x
    expect(flagFor({ open: 2, points: 4 }, 2, 5)).toBe(null); // 2x but only +2
    expect(flagFor({ open: 1, points: 1 }, 4, 5)).toBe('light');
    expect(flagFor({ open: 1, points: 2 }, 4, 5)).toBe(null); // exactly half
    expect(flagFor({ open: 1, points: 1 }, 2.5, 5)).toBe(null); // under half, but the average is too small to judge
    expect(flagFor({ open: 5, points: 9 }, 6, 5)).toBe(null); // 1.5x and +3: not far enough above
    expect(flagFor({ open: 5, points: 11 }, 6, 5)).toBe('heavy'); // 1.83x and +5
  });

  it('does not compare people in a group smaller than three, but still says when someone has nothing', () => {
    expect(flagFor({ open: 9, points: 18 }, 9, 2)).toBe(null);
    expect(flagFor({ open: 0, points: 0 }, 9, 2)).toBe('nothing');
  });

  it('raises the flags on real data, heaviest first', () => {
    const tasks = [
      ...Array.from({ length: 5 }, () => task('m1', 'todo', 'M')),
      task('m2', 'todo', 'S'),
      task('m3', 'todo', 'M'),
      task('m3', 'todo', 'M'),
      task('ha', 'todo', 'M'),
      task('ha', 'todo', 'M'),
    ];
    const [a] = workload(members[1], members, nodes, tasks, TODAY);
    // Loads: m1 10, ha 4, m3 4, m2 1, sa 0. Average 3.8.
    expect(a.average).toBeCloseTo(3.8);
    expect(a.people.map((p) => [p.member.id, p.flag])).toEqual([
      ['m1', 'heavy'],
      ['ha', null],
      ['m3', null],
      ['m2', 'light'],
      ['sa', 'nothing'],
    ]);
  });
});

describe('the sample fest', () => {
  it('shows Tanvi that Dhruv carries far more than Show Management average and Kabir has nothing yet', async () => {
    const { demoSnapshot } = await import('./demo');
    const s = demoSnapshot(TODAY);
    const tanvi = s.members.find((m) => m.id === 'tanvi')!;
    const [show] = workload(tanvi, s.members, s.nodes, s.tasks, TODAY);
    expect(show.name).toBe('Show Management');
    const flags = Object.fromEntries(show.people.map((p) => [p.member.name, p.flag]));
    expect(flags['Dhruv Saxena']).toBe('heavy');
    expect(flags['Kabir Malik']).toBe('nothing');
    expect(show.people[0].member.name).toBe('Dhruv Saxena');
    expect(show.people[0].weeks.reduce((a, b) => a + b)).toBeGreaterThanOrEqual(4);
  });
});
