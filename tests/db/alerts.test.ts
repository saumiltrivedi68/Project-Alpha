import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0005_alerts.sql. The clock is fixed at noon in India on 10 November. */

const NOW = '2026-11-10T06:30:00Z'; // 12:00 IST
const EARLY = '2026-11-10T01:00:00Z'; // 06:30 IST, before the daily summary

let f: Fest;
const t: Record<string, string> = {};

beforeAll(async () => {
  f = await setupFest();
  const add = async (key: string, due: string | null, touched: string, status = 'todo', reason: string | null = null) => {
    const [row] = await f.as(U.HA, () =>
      f.q(
        `insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, due_at, status, blocked_reason)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [f.space, f.node.A1, key, f.mid[U.MA], f.mid[U.HA], due, status, reason],
      ),
    );
    t[key] = row.id;
    // Backdate "last touched", which the task guard otherwise stamps with the real time.
    await f.q('alter table tasks disable trigger tasks_guard_trg');
    await f.q('update tasks set updated_at = $2 where id = $1', [row.id, touched]);
    await f.q('alter table tasks enable trigger tasks_guard_trg');
  };
  await add('due tomorrow', '2026-11-11', '2026-11-01T05:00:00Z');
  await add('overdue 1 day', '2026-11-09', '2026-11-01T05:00:00Z');
  await add('overdue 3 days', '2026-11-07', '2026-11-05T05:00:00Z');
  await add('overdue 3 days but touched', '2026-11-07', '2026-11-08T05:00:00Z');
  await add('overdue 5 days', '2026-11-05', '2026-11-01T05:00:00Z');
  await add('blocked 1 day', '2026-11-30', '2026-11-09T06:00:00Z', 'blocked', 'Waiting for a call back');
  await add('blocked 3 days', '2026-11-30', '2026-11-07T06:00:00Z', 'blocked', 'Vendor silent');
  await add('blocked 5 days', '2026-11-30', '2026-11-05T06:00:00Z', 'blocked', 'Waiting on admin');
  await add('finished', '2026-11-01', '2026-11-01T05:00:00Z', 'done');
});

afterAll(async () => {
  await f.db.close();
});

const alertsFor = async (user: string) =>
  (await f.q('select kind, task_id, dedupe_key from notifications where member_id = $1 order by dedupe_key', [f.mid[user]]));
const keysFor = async (user: string, key: string) =>
  (await alertsFor(user)).filter((n) => n.task_id === t[key]).map((n) => n.kind).sort();

describe('the hourly job', () => {
  it('writes nothing before 7 am except task alerts, and no summary', async () => {
    await f.q('select public.generate_alerts($1)', [EARLY]);
    expect((await alertsFor(U.SA)).some((n) => n.kind === 'summary')).toBe(false);
  });

  it('reminds the owner the day before', async () => {
    await f.q('select public.generate_alerts($1)', [NOW]);
    expect(await keysFor(U.MA, 'due tomorrow')).toEqual(['due_soon']);
    expect(await keysFor(U.SA, 'due tomorrow')).toEqual([]);
  });

  it('tells the owner the first day it is overdue, and no one else', async () => {
    expect(await keysFor(U.MA, 'overdue 1 day')).toEqual(['overdue']);
    expect(await keysFor(U.SA, 'overdue 1 day')).toEqual([]);
  });

  it('escalates to the boss after 2 untouched days, not if the owner touched it', async () => {
    expect(await keysFor(U.SA, 'overdue 3 days')).toEqual(['escalated']);
    expect(await keysFor(U.C, 'overdue 3 days')).toEqual([]);
    expect(await keysFor(U.SA, 'overdue 3 days but touched')).toEqual([]);
    expect(await keysFor(U.MA, 'overdue 3 days but touched')).toEqual(['overdue']);
  });

  it('escalates to the coordinator after 4 untouched days', async () => {
    expect(await keysFor(U.SA, 'overdue 5 days')).toEqual(['escalated']);
    expect(await keysFor(U.C, 'overdue 5 days')).toEqual(['escalated']);
  });

  it('escalates work blocked for too long', async () => {
    expect(await keysFor(U.SA, 'blocked 1 day')).toEqual([]);
    expect(await keysFor(U.SA, 'blocked 3 days')).toEqual(['blocked']);
    expect(await keysFor(U.C, 'blocked 3 days')).toEqual([]);
    expect(await keysFor(U.SA, 'blocked 5 days')).toEqual(['blocked']);
    expect(await keysFor(U.C, 'blocked 5 days')).toEqual(['blocked']);
  });

  it('ignores finished work', async () => {
    expect(await keysFor(U.MA, 'finished')).toEqual([]);
  });

  it('sends a daily summary to each leader with something to look at', async () => {
    for (const leader of [U.SA, U.HA, U.C]) {
      expect((await alertsFor(leader)).filter((n) => n.kind === 'summary')).toHaveLength(1);
    }
    expect((await alertsFor(U.HB)).filter((n) => n.kind === 'summary')).toHaveLength(0);
    const [summary] = await f.q(`select body from notifications where member_id = $1 and kind = 'summary'`, [f.mid[U.SA]]);
    expect(summary.body).toMatch(/4 overdue, 3 blocked, 1 due in the next 2 days\./);
  });

  it('never repeats an alert when it runs again', async () => {
    const before = (await f.q('select count(*)::int as n from notifications'))[0].n;
    const [{ n }] = await f.q('select public.generate_alerts($1) as n', [NOW]);
    expect(n).toBe(0);
    expect((await f.q('select count(*)::int as n from notifications'))[0].n).toBe(before);
  });
});

describe('who can see and change notifications', () => {
  it('shows people only their own', async () => {
    const mine = await f.as(U.MA, () => f.q('select member_id from notifications'));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((n) => n.member_id === f.mid[U.MA])).toBe(true);
    expect(await f.as(U.SA, () => f.q('select id from notifications where member_id = $1', [f.mid[U.MA]]))).toEqual([]);
  });

  it('lets people mark their own read, and change nothing else', async () => {
    const [n] = await f.as(U.MA, () => f.q('select id from notifications limit 1'));
    expect(await f.as(U.MA, () => f.q('update notifications set read_at = now() where id = $1 returning id', [n.id]))).toHaveLength(1);
    await expect(f.as(U.MA, () => f.q(`update notifications set title = 'Changed' where id = $1`, [n.id]))).rejects.toThrow(/only mark a notification read/);
    await expect(f.as(U.MA, () => f.q('update notifications set pushed_at = now() where id = $1', [n.id]))).rejects.toThrow(/only mark a notification read/);
    expect(await f.as(U.SA, () => f.q('update notifications set read_at = now() where id = $1 returning id', [n.id]))).toEqual([]);
  });

  it('lets nobody write notifications or run the job by hand', async () => {
    await expect(
      f.as(U.MA, () =>
        f.q(`insert into notifications (space_id, member_id, kind, title, dedupe_key) values ($1, $2, 'mention', 'Fake', 'x')`, [f.space, f.mid[U.SA]]),
      ),
    ).rejects.toThrow(/permission denied|row-level security/);
    await expect(f.as(U.C, () => f.q('select public.generate_alerts()'))).rejects.toThrow(/permission denied/);
    await expect(f.as(U.C, () => f.q('select * from public.alerts_to_deliver()'))).rejects.toThrow(/permission denied/);
  });

  it('gives the delivery service what to send, with email addresses', async () => {
    await f.db.exec('set role service_role');
    const rows = (await f.db.query<Record<string, any>>('select * from public.alerts_to_deliver()')).rows;
    await f.db.exec('reset role');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.find((r) => r.user_id === U.SA)?.email).toBe('sa@example.com');
    expect(rows.every((r) => r.quiet_start === 22 && r.quiet_end === 7 && r.timezone === 'Asia/Kolkata')).toBe(true);
  });
});

describe('mentions', () => {
  it('alerts people mentioned who are in the group, not outsiders or the author', async () => {
    const [g] = await f.q('select id from chat_groups where leader_member_id = $1', [f.mid[U.HA]]);
    const [m] = await f.as(U.MA, () =>
      f.q(
        `insert into chat_messages (group_id, space_id, author_member_id, body, mention_member_ids)
         values ($1, $2, $3, '@HA @MB @MA see this', $4) returning id`,
        [g.id, f.space, f.mid[U.MA], [f.mid[U.HA], f.mid[U.MB], f.mid[U.MA]]],
      ),
    );
    const got = await f.q(`select member_id from notifications where message_id = $1`, [m.id]);
    expect(got.map((r) => r.member_id)).toEqual([f.mid[U.HA]]);
  });
});
