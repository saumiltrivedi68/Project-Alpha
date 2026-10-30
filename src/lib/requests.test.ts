import { describe, expect, it } from 'vitest';
import { friendlyError } from './dbErrors';
import { demoSnapshot } from './demo';
import type { Applied } from './edits';
import * as R from './requests';
import type { SpaceSnapshot } from './snapshot';

const TODAY = '2026-10-30';
const base = demoSnapshot(TODAY);
const as = (id: string, s: SpaceSnapshot = base): SpaceSnapshot => ({ ...s, me: s.members.find((m) => m.id === id)! });
const must = (r: Applied) => {
  if (!r.ok) throw new Error(r.error);
  return r.snapshot;
};
const err = (r: Applied) => (r.ok ? null : r.error);
const task = (title: string, s: SpaceSnapshot = base) => s.tasks.find((t) => t.title === title)!;
const input = (title: string, kind: R.RequestInput['kind'], extra: Partial<R.RequestInput> = {}): R.RequestInput => ({
  taskId: task(title).id, kind, note: null, proposedDue: null, proposedOwnerMemberId: null, ...extra,
});

describe('parsing a request', () => {
  it('needs a real date for more time and a note for help', () => {
    expect(R.parseRequestInput({ taskId: 't1', kind: 'extension', proposedDue: '2026-02-30' })).toMatchObject({ ok: false });
    expect(R.parseRequestInput({ taskId: 't1', kind: 'help', note: '  ' })).toEqual({ ok: false, error: 'Say what help you need.' });
    expect(R.parseRequestInput({ taskId: 't1', kind: 'help', note: 'x'.repeat(501) })).toMatchObject({ ok: false });
    expect(R.parseRequestInput({ taskId: 't1', kind: 'nap' })).toMatchObject({ ok: false });
    const ok = R.parseRequestInput({ taskId: 't1', kind: 'handover', proposedDue: '2026-11-20', proposedOwnerMemberId: 'kabir', note: ' ok ' });
    expect(ok).toEqual({ ok: true, value: { taskId: 't1', kind: 'handover', note: 'ok', proposedDue: null, proposedOwnerMemberId: 'kabir' } });
  });
});

describe('asking', () => {
  it('only the owner of an unfinished task with someone above them may ask', () => {
    const pooja = as('pooja');
    expect(R.askBlocker(pooja.me, task('Barricades for OAT front row'), base.requests, 'extension')).toBeNull();
    expect(R.askBlocker(pooja.me, task('Lighting cue sheet'), base.requests, 'help')).toMatch(/owns a task/);
    expect(R.askBlocker(as('dhruv').me, task('Stage plot v3 signed off'), base.requests, 'help')).toMatch(/finished/);
    expect(R.askBlocker(as('aditi').me, { ...task('Close title sponsor'), ownerMemberId: 'aditi' }, base.requests, 'help')).toMatch(/no one above/);
    expect(R.askBlocker(as('siddharth').me, task('Line-check schedule for Pronite 1'), base.requests, 'help')).toMatch(/already asked/);
    // A different kind on the same task is fine.
    expect(R.askBlocker(as('siddharth').me, task('Line-check schedule for Pronite 1'), base.requests, 'extension')).toBeNull();
  });

  it('wants a later date, and someone else for a hand-over', () => {
    const pooja = as('pooja');
    const barricades = task('Barricades for OAT front row');
    expect(err(R.askRequest(pooja, input('Barricades for OAT front row', 'extension', { proposedDue: barricades.dueAt })))).toMatch(/after the current due date/);
    expect(err(R.askRequest(pooja, input('Barricades for OAT front row', 'handover', { proposedOwnerMemberId: 'pooja' })))).toMatch(/someone else/);
    const s = must(R.askRequest(pooja, input('Barricades for OAT front row', 'extension', { proposedDue: '2026-11-05', note: 'Vendor back Monday' })));
    expect(R.myRequests(s)[0]).toMatchObject({ kind: 'extension', status: 'pending', proposedDue: '2026-11-05' });
    expect(err(R.askRequest(s, input('Barricades for OAT front row', 'extension', { proposedDue: '2026-11-06' })))).toMatch(/already asked/);
  });

  it('suggests only people the boss could give the task to', () => {
    const names = R.handoverSuggestions(as('nikhil').me, base.members, base.space).map((m) => m.id);
    expect(names).toContain('kabir');
    expect(names).toContain('dhruv');
    expect(names).not.toContain('nikhil');
    expect(names).not.toContain('ayaan');
  });
});

describe('answering', () => {
  it('lists what is waiting for each person to answer', () => {
    expect(R.waitingForMe(as('dhruv')).map((r) => r.id)).toEqual(['req-help', 'req-handover']);
    expect(R.waitingForMe(as('tanvi')).map((r) => r.id).sort()).toEqual(['req-handover', 'req-help', 'req-more-time']);
    expect(R.waitingForMe(as('kunal')).map((r) => r.id)).toEqual(['req-more-time']);
    expect(R.waitingForMe(as('pooja'))).toEqual([]);
    expect(R.waitingForMe(as('ishaan'))).toEqual([]);
  });

  it('only someone above the asker may answer, and only once', () => {
    expect(err(R.decideRequest(as('ritika'), 'req-help', true, null, null))).toMatch(/only someone above/i);
    expect(err(R.decideRequest(as('siddharth'), 'req-help', true, null, null))).toMatch(/only someone above/i);
    const s = must(R.decideRequest(as('dhruv'), 'req-help', false, 'Ask Ananya, she patched it last year', null));
    expect(s.requests.find((r) => r.id === 'req-help')).toMatchObject({ status: 'declined', decidedByMemberId: 'dhruv' });
    expect(err(R.decideRequest(as('tanvi', s), 'req-help', true, null, null))).toMatch(/already been answered/);
  });

  it('approving more time moves the due date', () => {
    const s = must(R.decideRequest(as('kunal'), 'req-more-time', true, null, null));
    expect(task('Arrange green room for artists', s).dueAt).toBe('2026-11-14');
  });

  it('approving a hand-over gives the task to the suggested person, or to whoever the decider picks, within their rights', () => {
    const s = must(R.decideRequest(as('dhruv'), 'req-handover', true, null, null));
    expect(task('Truss load certificate', s).ownerMemberId).toBe('kabir');
    expect(err(R.decideRequest(as('dhruv'), 'req-handover', true, null, 'ayaan'))).toMatch(/cannot assign/);
    const t = must(R.decideRequest(as('tanvi'), 'req-handover', true, null, 'ayaan'));
    expect(task('Truss load certificate', t).ownerMemberId).toBe('ayaan');
    expect(t.requests.find((r) => r.id === 'req-handover')!.proposedOwnerMemberId).toBe('ayaan');
  });

  it('will not approve once the task has changed hands', () => {
    const moved = { ...base, tasks: base.tasks.map((t) => (t.title === 'Truss load certificate' ? { ...t, ownerMemberId: 'ananya' } : t)) };
    expect(err(R.decideRequest(as('dhruv', moved), 'req-handover', true, null, null))).toMatch(/changed since/);
  });
});

describe('withdrawing', () => {
  it('only the asker may withdraw, while it is open', () => {
    expect(err(R.withdrawRequest(as('dhruv'), 'req-help'))).toMatch(/only the person who asked/i);
    const s = must(R.withdrawRequest(as('siddharth'), 'req-help'));
    expect(s.requests.find((r) => r.id === 'req-help')!.status).toBe('withdrawn');
    expect(R.waitingForMe(as('dhruv', s)).map((r) => r.id)).toEqual(['req-handover']);
    expect(err(R.withdrawRequest(as('aman'), 'req-answered'))).toMatch(/already been answered/);
  });
});

describe('database messages', () => {
  it('reads the request rules back in plain words', () => {
    expect(friendlyError('duplicate key value violates unique constraint "task_requests_one_open"')).toMatch(/already asked/);
    expect(friendlyError('ask for a date after the current due date')).toBe('Ask for a date after the current due date.');
    expect(friendlyError('new row for relation "task_requests" violates check constraint "task_requests_check2"')).toMatch(/what help you need/);
  });
});
