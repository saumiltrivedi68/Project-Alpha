import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0008_activity.sql. */

let f: Fest;
let taskA1: string;
let taskB1: string;

beforeAll(async () => {
  f = await setupFest();
  [{ id: taskA1 }] = await f.as(U.SA, () =>
    f.q('insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, due_at) values ($1, $2, $3, $4, $5, $6) returning id', [
      f.space, f.node.A1, 'Posters for the main gate', f.mid[U.MA], f.mid[U.SA], '2026-11-10',
    ]),
  );
  [{ id: taskB1 }] = await f.as(U.HB, () =>
    f.q('insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id) values ($1, $2, $3, $4, $5) returning id', [
      f.space, f.node.B1, 'Secret B task', f.mid[U.MB], f.mid[U.HB],
    ]),
  );
});

afterAll(async () => {
  await f.db.close();
});

const feed = (user: string) => f.as(user, () => f.q('select kind, task_id, node_id, actor_member_id, subject_member_id, detail from activity order by created_at, kind'));
const about = async (user: string, task: string) => (await feed(user)).filter((a) => a.task_id === task).map((a) => a.kind);

describe('what gets logged', () => {
  it('logs a new task, its status changes, a new owner and a new date, with who did it', async () => {
    await f.as(U.MA, () => f.q(`update tasks set status = 'blocked', blocked_reason = 'Printer shut' where id = $1`, [taskA1]));
    await f.as(U.SA, () => f.q('update tasks set due_at = $2 where id = $1', [taskA1, '2026-11-12']));
    await f.as(U.SA, () => f.q('update tasks set owner_member_id = $2 where id = $1', [taskA1, f.mid[U.SA]]));
    await f.as(U.SA, () => f.q('update tasks set owner_member_id = $2 where id = $1', [taskA1, f.mid[U.MA]]));
    const rows = (await feed(U.SA)).filter((a) => a.task_id === taskA1);
    expect(rows.map((r) => r.kind)).toEqual(['task_added', 'status', 'due_moved', 'reassigned', 'reassigned']);
    expect(rows[3]).toMatchObject({ actor_member_id: f.mid[U.SA], subject_member_id: f.mid[U.SA] });
    expect(rows[1]).toMatchObject({ actor_member_id: f.mid[U.MA], detail: { from: 'todo', to: 'blocked', reason: 'Printer shut', title: 'Posters for the main gate' } });
    expect(rows[2].detail).toMatchObject({ from: '2026-11-10', to: '2026-11-12' });
    expect(rows[0]).toMatchObject({ actor_member_id: f.mid[U.SA], subject_member_id: f.mid[U.MA] });
  });

  it('logs new teams and people joining', async () => {
    const kinds = (await feed(U.C)).map((a) => a.kind);
    expect(kinds.filter((k) => k === 'team_added')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'joined').length).toBeGreaterThanOrEqual(6);
  });

  it('logs an answered request', async () => {
    const [{ id }] = await f.as(U.MA, () =>
      f.q(`insert into task_requests (space_id, task_id, kind, from_member_id, proposed_due) values ($1, $2, 'extension', $3, '2026-11-20') returning id`, [f.space, taskA1, f.mid[U.MA]]),
    );
    await f.as(U.SA, () => f.q('select public.decide_request($1, true, null, null)', [id]));
    const row = (await feed(U.MA)).find((a) => a.kind === 'request_answered')!;
    expect(row).toMatchObject({ actor_member_id: f.mid[U.SA], subject_member_id: f.mid[U.MA], detail: { request: 'extension', answer: 'approved' } });
  });
});

describe('who sees what', () => {
  it('shows a task’s activity only to people who can read the task', async () => {
    // Heads see the whole tree by default, so HB may read team A's task, and its activity.
    for (const u of [U.MA, U.SA, U.HA, U.C, U.HB]) expect(await about(u, taskA1)).toContain('status');
    for (const u of [U.MB, U.OUT]) expect(await about(u, taskA1)).toEqual([]);
    expect(await about(U.MB, taskB1)).toContain('task_added');
    expect(await about(U.MA, taskB1)).toEqual([]);
  });

  it('shows joining to the whole space and nobody outside it', async () => {
    expect((await feed(U.MB)).some((a) => a.kind === 'joined')).toBe(true);
    expect(await feed(U.OUT)).toEqual([]);
  });

  it('nobody can write, change or delete entries', async () => {
    await expect(f.as(U.C, () => f.q(`insert into activity (space_id, kind) values ($1, 'joined')`, [f.space]))).rejects.toThrow(/permission denied/);
    await expect(f.as(U.C, () => f.q(`update activity set kind = 'joined'`))).rejects.toThrow(/permission denied/);
    await expect(f.as(U.C, () => f.q('delete from activity'))).rejects.toThrow(/permission denied/);
  });

  it('a deleted task takes its entries with it', async () => {
    await f.as(U.HB, () => f.q('delete from tasks where id = $1', [taskB1]));
    expect((await f.q('select id from activity where task_id = $1', [taskB1]))).toEqual([]);
    expect(JSON.stringify(await f.q('select detail from activity'))).not.toContain('Secret B task');
  });
});
