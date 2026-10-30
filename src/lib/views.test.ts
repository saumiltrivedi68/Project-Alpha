import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import * as E from './edits';
import type { SpaceSnapshot } from './snapshot';
import { parseAttachment, parseChecklistText, safeFileName } from './validate';
import { fileSize, myDay, openBoard, readableTasks, taskExtras } from './views';

const TODAY = '2026-10-30';
const base = demoSnapshot(TODAY);
const as = (id: string, s: SpaceSnapshot = base): SpaceSnapshot => ({ ...s, me: s.members.find((m) => m.id === id)! });
const must = (r: E.Applied) => {
  if (!r.ok) throw new Error(r.error);
  return r.snapshot;
};
const taskId = (title: string) => base.tasks.find((t) => t.title === title)!.id;

describe('who can read which tasks', () => {
  it('gives heads everything and members their branch, their own work and the open board', () => {
    expect(readableTasks(as('tanvi'))).toHaveLength(base.tasks.length);
    const pooja = readableTasks(as('pooja'));
    expect(pooja.some((t) => t.title === 'Barricades for OAT front row')).toBe(true);
    expect(pooja.some((t) => t.title === 'Close title sponsor')).toBe(false);
    // An open-board task in Public Relations, outside Pooja's branch.
    expect(pooja.some((t) => t.title === 'Design the Instagram story for Pronite 1')).toBe(true);
  });
});

describe('my day', () => {
  it('lists only my open tasks, overdue first, grouped by how soon', () => {
    const groups = myDay(base.tasks, 'dhruv', TODAY);
    expect(groups.map((g) => g.group)).toEqual(['week']);
    expect(groups[0].tasks.map((t) => t.title)).toEqual([
      'Two extra 32A power lines for monitors',
      'Confirm OAT stage dimensions with the vendor',
      'Plan crowd barriers with security',
      'Get fire-safety sign-off for the pyro',
    ]);
    const pooja = myDay(base.tasks, 'pooja', TODAY);
    expect(pooja[0]).toMatchObject({ group: 'overdue' });
    expect(pooja[0].tasks[0].title).toBe('Barricades for OAT front row');
  });

  it('puts undated work last and leaves finished work out', () => {
    const s = must(E.addTask(as('dhruv'), { nodeId: 'stage', title: 'Someday', notes: null, ownerMemberId: 'dhruv', openToClaim: false, dueAt: null, size: 'S', status: 'todo', blockedReason: null }));
    const groups = myDay(s.tasks, 'dhruv', TODAY);
    expect(groups.at(-1)).toMatchObject({ group: 'undated' });
    expect(groups.flatMap((g) => g.tasks).some((t) => t.status === 'done')).toBe(false);
  });
});

describe('open board', () => {
  it('lists unclaimed open work, soonest first, and drops it once claimed', () => {
    const board = openBoard(base.tasks);
    expect(board.map((t) => t.dueAt)).toEqual([...board.map((t) => t.dueAt)].sort());
    expect(board.every((t) => t.ownerMemberId === null)).toBe(true);
    const claimed = must(E.claimTask(as('pooja'), board[0].id));
    expect(openBoard(claimed.tasks)).toHaveLength(board.length - 1);
  });
});

describe('checklists', () => {
  const barricades = taskId('Barricades for OAT front row');

  it('lets the people above add and remove items, and the owner only tick them', () => {
    const s = must(E.addChecklistItem(as('dhruv'), barricades, 'Book a tempo for pickup'));
    expect(taskExtras(s, barricades)).toMatchObject({ items: 4, checked: 1 });
    expect(E.addChecklistItem(as('pooja'), barricades, 'Mine').ok).toBe(false);
    const item = s.checklist.find((c) => c.text === 'Book a tempo for pickup')!;
    const ticked = must(E.setChecklistItemDone(as('pooja', s), item.id, true));
    expect(taskExtras(ticked, barricades).checked).toBe(2);
    expect(E.deleteChecklistItem(as('pooja', ticked), item.id).ok).toBe(false);
    expect(E.setChecklistItemDone(as('kunal', s), item.id, true).ok).toBe(false);
  });

  it('removes a task’s items along with the task', () => {
    const s = must(E.deleteTask(as('tanvi'), barricades));
    expect(s.checklist.some((c) => c.taskId === barricades)).toBe(false);
  });

  it('refuses empty or very long items', () => {
    expect(parseChecklistText('  ').ok).toBe(false);
    expect(parseChecklistText('x'.repeat(201)).ok).toBe(false);
    expect(parseChecklistText(' Tape ')).toEqual({ ok: true, value: 'Tape' });
  });
});

describe('attachments', () => {
  const barricades = taskId('Barricades for OAT front row');
  const file = { name: 'quote.pdf', sizeBytes: 2048, mime: 'application/pdf' };

  it('lets the owner attach and remove their own file, but not someone else’s', () => {
    const s = must(E.addAttachment(as('pooja'), barricades, file, 'blob:1'));
    const mine = s.attachments[0];
    expect(mine.uploadedByMemberId).toBe('pooja');
    expect(E.addAttachment(as('kunal'), barricades, file, 'blob:2').ok).toBe(false);
    const byDhruv = must(E.addAttachment(as('dhruv', s), barricades, file, 'blob:3')).attachments[1];
    const s2 = must(E.addAttachment(as('dhruv', s), barricades, file, 'blob:3'));
    expect(E.deleteAttachment(as('pooja', s2), s2.attachments[1].id).ok).toBe(false);
    expect(E.deleteAttachment(as('dhruv', s2), mine.id).ok).toBe(true);
    expect(byDhruv.uploadedByMemberId).toBe('dhruv');
  });

  it('checks files before upload and makes storage-safe names', () => {
    expect(parseAttachment({ name: 'big.mov', size: 11 * 1024 * 1024, type: 'video/quicktime' })).toMatchObject({ ok: false, error: expect.stringMatching(/10 MB/) });
    expect(parseAttachment({ name: 'empty.txt', size: 0, type: 'text/plain' }).ok).toBe(false);
    expect(parseAttachment({ name: 'stage.jpg', size: 500_000, type: '' })).toMatchObject({ ok: true, value: { mime: 'application/octet-stream' } });
    expect(safeFileName('Stage plot (v3) final!.pdf')).toBe('Stage-plot-v3-final-.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(fileSize(1_258_291)).toBe('1.2 MB');
    expect(fileSize(2048)).toBe('2 KB');
  });
});
