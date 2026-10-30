import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0006_requests.sql. */

let f: Fest;
const MA2 = '00000000-0000-4000-8000-0000000000a4';
const task: Record<string, string> = {};

beforeAll(async () => {
  f = await setupFest();
  // A second member under SA, to hand work to.
  await f.q('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [MA2, 'ma2@example.com', '{"full_name":"User MA2"}']);
  const code = (await f.q('select invite_code from spaces where id = $1', [f.space]))[0].invite_code;
  await f.as(MA2, () => f.q('select public.join_space($1)', [code]));
  f.mid[MA2] = (await f.q('select id from members where user_id = $1', [MA2]))[0].id;
  await f.as(U.C, () => f.q('update members set role = $2, parent_member_id = $3, node_id = $4 where id = $1', [f.mid[MA2], 'member', f.mid[U.SA], f.node.A1]));

  const add = async (key: string, owner: string, by: string, due: string | null, status = 'todo') => {
    task[key] = (
      await f.as(by, () =>
        f.q(
          'insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, due_at, status) values ($1, $2, $3, $4, $5, $6, $7) returning id',
          [f.space, key.startsWith('c ') ? f.node.A : f.node.A1, key, f.mid[owner], f.mid[by], due, status],
        ),
      )
    )[0].id;
  };
  await add('posters', U.MA, U.SA, '2026-11-10');
  await add('stage', U.MA, U.SA, '2026-11-12');
  await add('finished', U.MA, U.SA, '2026-11-01', 'done');
  await add('c budget', U.C, U.C, '2026-11-12');
});

afterAll(async () => {
  await f.db.close();
});

const ask = (user: string, key: string, kind: string, extra: { due?: string; owner?: string; note?: string } = {}) =>
  f.as(user, () =>
    f.q(
      `insert into task_requests (space_id, task_id, kind, from_member_id, proposed_due, proposed_owner_member_id, note)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [f.space, task[key], kind, f.mid[user], extra.due ?? null, extra.owner ? f.mid[extra.owner] : null, extra.note ?? null],
    ),
  );
const decide = (user: string, id: string, approve: boolean, note: string | null = null, owner: string | null = null) =>
  f.as(user, () => f.q('select public.decide_request($1, $2, $3, $4)', [id, approve, note, owner ? f.mid[owner] : null]));
const visible = (user: string) => f.as(user, () => f.q('select id from task_requests'));
const alerts = (user: string) => f.q(`select title, body from notifications where member_id = $1 and kind = 'request' order by created_at`, [f.mid[user]]);
const taskRow = async (key: string) => (await f.q('select owner_member_id, due_at::text as due from tasks where id = $1', [task[key]]))[0];
const req = async (id: string) => (await f.q('select * from task_requests where id = $1', [id]))[0];

let extension: string;
let help: string;
let handover: string;

describe('asking', () => {
  it('lets the owner ask for more time, and alerts their direct boss only', async () => {
    [{ id: extension }] = await ask(U.MA, 'posters', 'extension', { due: '2026-11-14', note: 'Printer is shut till Monday' });
    const sa = await alerts(U.SA);
    expect(sa).toHaveLength(1);
    expect(sa[0].title).toMatch(/asks for more time: posters$/);
    expect(sa[0].body).toBe('Printer is shut till Monday');
    expect(await alerts(U.HA)).toEqual([]);
  });

  it('allows one open request of each kind per task', async () => {
    await expect(ask(U.MA, 'posters', 'extension', { due: '2026-11-20' })).rejects.toThrow(/duplicate|unique/);
  });

  it('wants a later date for more time, and a reason for help', async () => {
    await expect(ask(U.MA, 'stage', 'extension', { due: '2026-11-11' })).rejects.toThrow(/after the current due date/);
    await expect(ask(U.MA, 'stage', 'extension')).rejects.toThrow(/check/);
    await expect(ask(U.MA, 'stage', 'help', { note: '   ' })).rejects.toThrow(/check/);
    [{ id: help }] = await ask(U.MA, 'stage', 'help', { note: 'Need two people to carry the truss' });
  });

  it('only lets the owner ask, for themselves, on an unfinished task', async () => {
    await expect(ask(U.MB, 'stage', 'extension', { due: '2026-11-20' })).rejects.toThrow(/row-level security/);
    // SA can read MA's task and has someone above, but it is not SA's task to ask about.
    await expect(ask(U.SA, 'stage', 'extension', { due: '2026-11-20' })).rejects.toThrow(/row-level security/);
    await expect(
      f.as(U.SA, () =>
        f.q('insert into task_requests (space_id, task_id, kind, from_member_id, proposed_due) values ($1, $2, $3, $4, $5)', [f.space, task.stage, 'extension', f.mid[U.MA], '2026-11-20']),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(ask(U.MA, 'finished', 'extension', { due: '2026-11-20' })).rejects.toThrow(/row-level security/);
  });

  it('cannot be sent pre-answered', async () => {
    await expect(
      f.as(U.MA, () =>
        f.q(`insert into task_requests (space_id, task_id, kind, from_member_id, proposed_due, status) values ($1, $2, 'extension', $3, '2026-11-20', 'approved')`, [f.space, task.stage, f.mid[U.MA]]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('is not open to someone with no one above them', async () => {
    await expect(ask(U.C, 'c budget', 'help', { note: 'Need a hand' })).rejects.toThrow(/row-level security/);
  });
});

describe('who sees requests', () => {
  it('shows a request to the asker and everyone above them, and no one else', async () => {
    for (const u of [U.MA, U.SA, U.HA, U.C]) expect((await visible(u)).map((r) => r.id).sort()).toEqual([extension, help].sort());
    for (const u of [U.HB, U.MB, MA2, U.OUT]) expect(await visible(u)).toEqual([]);
  });
});

describe('answering', () => {
  it('does not let someone outside the chain answer', async () => {
    // HB cannot even see the request.
    await expect(decide(U.HB, extension, true)).rejects.toThrow(/request not found/);
    const rows = await f.as(U.HB, () => f.q(`update task_requests set status = 'declined' where id = $1 returning id`, [extension]));
    expect(rows).toEqual([]);
  });

  it('does not let the asker answer their own request', async () => {
    await expect(decide(U.MA, extension, true)).rejects.toThrow(/only someone above/);
    await expect(f.as(U.MA, () => f.q(`update task_requests set status = 'declined' where id = $1`, [extension]))).rejects.toThrow(/only someone above/);
  });

  it('cannot be marked approved without making the change', async () => {
    await expect(f.as(U.SA, () => f.q(`update task_requests set status = 'approved' where id = $1`, [extension]))).rejects.toThrow(/decide_request/);
  });

  it('approving more time moves the due date and tells the asker', async () => {
    await decide(U.SA, extension, true, 'Fine, but no later');
    expect((await taskRow('posters')).due).toBe('2026-11-14');
    expect(await req(extension)).toMatchObject({ status: 'approved', decided_by_member_id: f.mid[U.SA], decision_note: 'Fine, but no later' });
    expect((await alerts(U.MA)).map((a) => a.title)).toEqual(['Approved: posters']);
  });

  it('an answer is final', async () => {
    await expect(decide(U.HA, extension, false)).rejects.toThrow(/already been answered/);
    await expect(f.as(U.SA, () => f.q(`update task_requests set decision_note = 'x' where id = $1`, [extension]))).rejects.toThrow(/already been answered/);
  });

  it('a request cannot be edited once sent', async () => {
    await expect(f.as(U.MA, () => f.q(`update task_requests set note = 'changed' where id = $1`, [help]))).rejects.toThrow(/cannot be changed/);
  });

  it('anyone higher up can answer too, and declining changes nothing', async () => {
    await decide(U.HA, help, false, 'Ask MA2 directly');
    expect(await req(help)).toMatchObject({ status: 'declined', decided_by_member_id: f.mid[U.HA] });
    expect((await alerts(U.MA)).map((a) => a.title)).toContain('Declined: stage');
  });
});

describe('handing over', () => {
  it('hands the task only to someone the person approving could assign it to', async () => {
    [{ id: handover }] = await ask(U.MA, 'stage', 'handover', { owner: MA2, note: 'MA2 knows the vendor' });
    await expect(decide(U.HA, handover, true, null, U.MB)).rejects.toThrow(/cannot assign this task to that person/);
    expect((await taskRow('stage')).owner_member_id).toBe(f.mid[U.MA]);
    expect((await req(handover)).status).toBe('pending');
    await decide(U.HA, handover, true);
    expect((await taskRow('stage')).owner_member_id).toBe(f.mid[MA2]);
    expect(await req(handover)).toMatchObject({ status: 'approved', proposed_owner_member_id: f.mid[MA2] });
  });

  it('refuses to hand a task to the person asking', async () => {
    await expect(ask(U.MA, 'posters', 'handover', { owner: U.MA })).rejects.toThrow(/someone else/);
  });

  it('will not approve if the task changed hands since the request', async () => {
    const [{ id }] = await ask(U.MA, 'posters', 'handover', { note: 'Anyone free?' });
    await f.as(U.SA, () => f.q('update tasks set owner_member_id = $2 where id = $1', [task.posters, f.mid[MA2]]));
    await expect(decide(U.SA, id, true, null, MA2)).rejects.toThrow(/changed since/);
  });
});

describe('withdrawing', () => {
  it('lets only the asker withdraw an open request', async () => {
    await f.as(U.SA, () => f.q('update tasks set owner_member_id = $2 where id = $1', [task.posters, f.mid[U.MA]]));
    const [{ id }] = await ask(U.MA, 'posters', 'help', { note: 'Need the van' });
    await expect(f.as(U.SA, () => f.q(`update task_requests set status = 'withdrawn' where id = $1`, [id]))).rejects.toThrow(/only the person who asked/);
    await f.as(U.MA, () => f.q(`update task_requests set status = 'withdrawn' where id = $1`, [id]));
    expect((await req(id)).status).toBe('withdrawn');
    await expect(decide(U.SA, id, true)).rejects.toThrow(/already been answered/);
  });
});
