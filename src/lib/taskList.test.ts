import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import {
  addDays,
  byDueDay,
  calendarWeeks,
  DEFAULT_FILTER,
  dueChoices,
  filterTasks,
  groupTasks,
  monthLabel,
  shiftMonth,
  weekday,
  type TaskFilter,
} from './taskList';
import { daysUntil } from './health';

const TODAY = '2026-10-30'; // a Friday
const s = demoSnapshot(TODAY);
const ctx = { nodes: s.nodes, members: s.members, meId: 'dhruv', today: TODAY };
const run = (f: Partial<TaskFilter>) => filterTasks(s.tasks, { ...DEFAULT_FILTER, ...f }, ctx);

describe('filtering tasks', () => {
  it('shows open work by default, soonest due first and undated last', () => {
    const open = run({});
    expect(open.length).toBe(s.tasks.filter((t) => t.status !== 'done').length);
    const dated = open.filter((t) => t.dueAt).map((t) => t.dueAt!);
    expect(dated).toEqual([...dated].sort());
    const firstUndated = open.findIndex((t) => !t.dueAt);
    if (firstUndated !== -1) expect(open.slice(firstUndated).every((t) => !t.dueAt)).toBe(true);
  });

  it('narrows by preset', () => {
    expect(run({ preset: 'mine' }).every((t) => t.ownerMemberId === 'dhruv' && t.status !== 'done')).toBe(true);
    expect(run({ preset: 'mine' }).length).toBeGreaterThan(0);
    const overdue = run({ preset: 'overdue' });
    expect(overdue.length).toBeGreaterThan(0);
    expect(overdue.every((t) => t.status !== 'done' && daysUntil(t.dueAt!, TODAY) < 0)).toBe(true);
    expect(run({ preset: 'blocked' }).every((t) => t.status === 'blocked')).toBe(true);
    expect(run({ preset: 'done' }).every((t) => t.status === 'done')).toBe(true);
    expect(run({ preset: 'all' })).toHaveLength(s.tasks.length);
    const week = run({ preset: 'week' });
    expect(week.every((t) => daysUntil(t.dueAt!, TODAY) >= 0 && daysUntil(t.dueAt!, TODAY) <= 7)).toBe(true);
  });

  it('includes sub-teams when filtering by a team', () => {
    const show = run({ preset: 'all', teamId: 'show' });
    expect(show.some((t) => t.nodeId === 'stage')).toBe(true);
    expect(show.every((t) => ['show', 'stage', 'pronites', 'comedy'].includes(t.nodeId) || s.nodes.find((n) => n.id === t.nodeId)?.parentId === 'show')).toBe(
      true,
    );
    expect(run({ preset: 'all', teamId: 'stage' }).every((t) => t.nodeId === 'stage')).toBe(true);
  });

  it('filters by person, the open board, or nobody', () => {
    expect(run({ preset: 'all', ownerId: 'pooja' }).every((t) => t.ownerMemberId === 'pooja')).toBe(true);
    const board = run({ preset: 'all', ownerId: 'board' });
    expect(board.length).toBeGreaterThan(0);
    expect(board.every((t) => t.ownerMemberId === null && t.openToClaim)).toBe(true);
    expect(run({ preset: 'all', ownerId: 'none' }).every((t) => t.ownerMemberId === null && !t.openToClaim)).toBe(true);
    // An unowned task that is not on the board belongs to "nobody", never to the board.
    const loose = { ...board[0], id: 'loose', title: 'Loose end', openToClaim: false };
    const withLoose = filterTasks([...s.tasks, loose], { ...DEFAULT_FILTER, preset: 'all', ownerId: 'board' }, ctx);
    expect(withLoose.some((t) => t.id === 'loose')).toBe(false);
    expect(filterTasks([...s.tasks, loose], { ...DEFAULT_FILTER, preset: 'all', ownerId: 'none' }, ctx).map((t) => t.id)).toEqual(['loose']);
  });

  it('matches every word of the text, ignoring case and accents, in title, team or person', () => {
    expect(run({ preset: 'all', text: 'BARRICADES oat' }).map((t) => t.title)).toEqual(['Barricades for OAT front row']);
    // By team name and by owner name.
    expect(run({ preset: 'all', text: 'stage sound' }).length).toBeGreaterThan(0);
    expect(run({ preset: 'all', text: 'pooja' }).every((t) => t.ownerMemberId === 'pooja')).toBe(true);
    expect(run({ preset: 'all', text: 'zzzz' })).toEqual([]);
  });
});

describe('grouping tasks', () => {
  const all = run({ preset: 'all' });

  it('groups by due date in time order, done last, overdue flagged', () => {
    const groups = groupTasks(all, 'due', ctx);
    const keys = groups.map((g) => g.key);
    const order = ['overdue', 'today', 'tomorrow', 'week', 'later', 'undated', 'done'];
    expect(keys).toEqual(order.filter((k) => keys.includes(k)));
    expect(groups.find((g) => g.key === 'overdue')?.alert).toBe(true);
    expect(groups.reduce((n, g) => n + g.tasks.length, 0)).toBe(all.length);
  });

  it('groups by top-level team in tree order', () => {
    const groups = groupTasks(all, 'team', ctx);
    const tops = s.nodes.filter((n) => n.parentId === null).sort((a, b) => a.sort - b.sort);
    expect(groups.map((g) => g.label)).toEqual(tops.map((t) => t.name).filter((n) => groups.some((g) => g.label === n)));
    expect(groups.find((g) => g.label === 'Show Management')!.tasks.some((t) => t.nodeId === 'stage')).toBe(true);
  });

  it('groups by person with "You" first and the open board after people', () => {
    const groups = groupTasks(all, 'owner', ctx);
    expect(groups[0].label).toBe('You');
    const board = groups.findIndex((g) => g.key === 'board');
    expect(board).toBeGreaterThan(0);
    expect(groups.slice(1, board).every((g) => g.key !== 'none')).toBe(true);
  });

  it('groups by status, blocked first', () => {
    const groups = groupTasks(all, 'status', ctx);
    expect(groups[0].key).toBe('blocked');
    expect(groups.at(-1)!.key).toBe('done');
  });

  it('returns nothing for no tasks', () => {
    expect(groupTasks([], 'none', ctx)).toEqual([]);
    expect(groupTasks([], 'team', ctx)).toEqual([]);
  });
});

describe('dates', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-10-30', 3)).toBe('2026-11-02');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('numbers weekdays from Monday', () => {
    expect(weekday('2026-11-02')).toBe(0); // Monday
    expect(weekday('2026-11-01')).toBe(6); // Sunday
  });

  it('lays a month out in full Monday-first weeks', () => {
    const weeks = calendarWeeks('2026-11');
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    // 1 November 2026 is a Sunday, so the first week starts on Monday 26 October.
    expect(weeks[0][0]).toEqual({ iso: '2026-10-26', day: 26, inMonth: false });
    expect(weeks[0][6]).toEqual({ iso: '2026-11-01', day: 1, inMonth: true });
    expect(weeks.flat().filter((d) => d.inMonth)).toHaveLength(30);
    expect(weeks.at(-1)!.some((d) => d.iso === '2026-11-30')).toBe(true);
    // February 2027 starts on a Monday: exactly four weeks, no padding.
    expect(calendarWeeks('2027-02')).toHaveLength(4);
  });

  it('moves between months and names them', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthLabel('2026-11')).toBe('November 2026');
  });

  it('collects tasks by due day', () => {
    const map = byDueDay(s.tasks);
    const any = s.tasks.find((t) => t.dueAt)!;
    expect(map.get(any.dueAt!)!.some((t) => t.id === any.id)).toBe(true);
    expect([...map.values()].flat()).toHaveLength(s.tasks.filter((t) => t.dueAt).length);
  });

  it('offers due-date shortcuts, with the day before the event only when there is time', () => {
    const picks = dueChoices(TODAY, '2026-11-22');
    expect(picks.map((p) => p.label)).toEqual(['Today', 'Tomorrow', 'In 3 days', 'Next Monday', 'In 2 weeks', 'Day before the event']);
    expect(picks.find((p) => p.label === 'Next Monday')!.iso).toBe('2026-11-02');
    expect(picks.at(-1)!.iso).toBe('2026-11-21');
    // From a Monday, "next Monday" is a week away, not today.
    expect(dueChoices('2026-11-02', null).find((p) => p.label === 'Next Monday')!.iso).toBe('2026-11-09');
    expect(dueChoices(TODAY, '2026-10-31').some((p) => p.label === 'Day before the event')).toBe(false);
    expect(dueChoices(TODAY, null)).toHaveLength(5);
  });
});
