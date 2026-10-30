import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0002_editing_rules.sql, tested as different signed-in users. */

let f: Fest;

beforeAll(async () => {
  f = await setupFest();
});

afterAll(async () => {
  await f.db.close();
});

const addNode = (user: string, name: string, parent: string | null) =>
  f.as(user, () => f.q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3) returning id', [f.space, name, parent]));

const nodeExists = async (id: string) => (await f.q('select 1 from nodes where id = $1', [id])).length === 1;

describe('deleting teams', () => {
  it('does not let a head delete the team they head', async () => {
    const [x] = await addNode(U.HA, 'A temp', f.node.A);
    await f.as(U.C, () => f.q('update nodes set head_member_id = $2 where id = $1 returning id', [x.id, f.mid[U.SA]]));
    // SA heads the new sub-team but is not above it.
    await f.as(U.SA, () => f.q('delete from nodes where id = $1', [x.id]));
    expect(await nodeExists(x.id)).toBe(true);
    // HA heads the team above it, so may delete it.
    await f.as(U.HA, () => f.q('delete from nodes where id = $1', [x.id]));
    expect(await nodeExists(x.id)).toBe(false);
  });

  it('leaves top-level teams to the coordinator', async () => {
    const [x] = await addNode(U.C, 'Top temp', null);
    await f.as(U.C, () => f.q('update nodes set head_member_id = $2 where id = $1 returning id', [x.id, f.mid[U.HA]]));
    await f.as(U.HA, () => f.q('delete from nodes where id = $1', [x.id]));
    expect(await nodeExists(x.id)).toBe(true);
    await f.as(U.C, () => f.q('delete from nodes where id = $1', [x.id]));
    expect(await nodeExists(x.id)).toBe(false);
  });

  it('does not let another branch delete a team', async () => {
    const [x] = await addNode(U.HA, 'A temp 2', f.node.A);
    await f.as(U.HB, () => f.q('delete from nodes where id = $1', [x.id]));
    expect(await nodeExists(x.id)).toBe(true);
  });
});

describe('moving teams', () => {
  it('refuses to move a team under itself or its own sub-team', async () => {
    await expect(f.as(U.C, () => f.q('update nodes set parent_id = $1 where id = $1', [f.node.A]))).rejects.toThrow(/under itself/);
    await expect(
      f.as(U.C, () => f.q('update nodes set parent_id = $2 where id = $1', [f.node.A, f.node.A1])),
    ).rejects.toThrow(/under itself/);
  });

  it('lets the coordinator move a sub-team to another team', async () => {
    const [x] = await addNode(U.C, 'Movable', f.node.A);
    await f.as(U.C, () => f.q('update nodes set parent_id = $2 where id = $1 returning id', [x.id, f.node.B]));
    expect((await f.q('select parent_id from nodes where id = $1', [x.id]))[0].parent_id).toBe(f.node.B);
  });

  it('does not let a head move their sub-team into another branch', async () => {
    const [x] = await addNode(U.HA, 'Stays in A', f.node.A);
    const rows = await f.as(U.HA, () => f.q('update nodes set parent_id = $2 where id = $1 returning id', [x.id, f.node.B])).catch(() => []);
    expect(rows).toEqual([]);
    expect((await f.q('select parent_id from nodes where id = $1', [x.id]))[0].parent_id).toBe(f.node.A);
  });
});

describe('who heads a team', () => {
  it('does not let a head hand their own team to someone else', async () => {
    await expect(
      f.as(U.SA, () => f.q('update nodes set head_member_id = $2 where id = $1', [f.node.A1, f.mid[U.MA]])),
    ).rejects.toThrow(/only someone above/);
  });

  it('lets the head above, and the coordinator, change it', async () => {
    await f.as(U.HA, () => f.q('update nodes set head_member_id = $2 where id = $1 returning id', [f.node.A1, f.mid[U.MA]]));
    expect((await f.q('select head_member_id from nodes where id = $1', [f.node.A1]))[0].head_member_id).toBe(f.mid[U.MA]);
    await f.as(U.C, () => f.q('update nodes set head_member_id = $2 where id = $1 returning id', [f.node.A1, f.mid[U.SA]]));
    expect((await f.q('select head_member_id from nodes where id = $1', [f.node.A1]))[0].head_member_id).toBe(f.mid[U.SA]);
  });

  it('leaves renaming a team to the people above it, as 0001 already does', async () => {
    await expect(
      f.as(U.SA, () => f.q(`update nodes set name = 'Renamed by its head' where id = $1`, [f.node.A1])),
    ).rejects.toThrow(/row-level security/);
    await f.as(U.HA, () => f.q(`update nodes set name = 'Sub A1 renamed' where id = $1 returning id`, [f.node.A1]));
    expect((await f.q('select name from nodes where id = $1', [f.node.A1]))[0].name).toBe('Sub A1 renamed');
  });

  it('lets a head add sub-teams under the team they head, and read them back', async () => {
    const [x] = await addNode(U.SA, 'Under A1', f.node.A1);
    expect(await nodeExists(x.id)).toBe(true);
    const seen = await f.as(U.SA, () => f.q('select id from nodes where id = $1', [x.id]));
    expect(seen).toHaveLength(1);
  });

  it('shows a sub-head the team they head even when they sit in another team', async () => {
    // MB sits in B1 but is made head of a new sub-team under A.
    const [x] = await addNode(U.HA, 'Headed from B', f.node.A);
    await f.as(U.HA, () => f.q('update nodes set head_member_id = $2 where id = $1 returning id', [x.id, f.mid[U.MB]]));
    const seen = await f.as(U.MB, () => f.q('select id from nodes where id = $1', [x.id]));
    expect(seen).toHaveLength(1);
    // ...but still nothing else of team A.
    const a1 = await f.as(U.MB, () => f.q('select id from nodes where id = $1', [f.node.A1]));
    expect(a1).toHaveLength(0);
  });
});

describe('reporting lines and roles', () => {
  it('refuses a reporting loop', async () => {
    await expect(
      f.as(U.C, () => f.q('update members set parent_member_id = $2 where id = $1', [f.mid[U.HA], f.mid[U.MA]])),
    ).rejects.toThrow(/report to themselves or to a person below/);
    await expect(
      f.as(U.C, () => f.q('update members set parent_member_id = $1 where id = $1', [f.mid[U.HB]])),
    ).rejects.toThrow(/report to themselves/);
  });

  it('keeps at least one coordinator', async () => {
    await expect(
      f.as(U.C, () => f.q(`update members set role = 'head' where id = $1`, [f.mid[U.C]])),
    ).rejects.toThrow(/at least one coordinator/);
  });

  it('allows stepping down once someone else is coordinator', async () => {
    await f.as(U.C, () => f.q(`update members set role = 'coordinator' where id = $1 returning id`, [f.mid[U.HB]]));
    await f.as(U.C, () => f.q(`update members set role = 'head' where id = $1 returning id`, [f.mid[U.C]]));
    expect((await f.q('select role from members where id = $1', [f.mid[U.C]]))[0].role).toBe('head');
    // Put things back for the other tests.
    await f.as(U.HB, () => f.q(`update members set role = 'coordinator' where id = $1 returning id`, [f.mid[U.C]]));
    await f.as(U.C, () => f.q(`update members set role = 'head' where id = $1 returning id`, [f.mid[U.HB]]));
    expect((await f.q('select role from members where id = $1', [f.mid[U.HB]]))[0].role).toBe('head');
  });
});

describe('space settings', () => {
  it('never changes who created the space', async () => {
    await expect(
      f.as(U.C, () => f.q('update spaces set created_by = $2 where id = $1', [f.space, U.HA])),
    ).rejects.toThrow(/who created a space/);
  });
});

describe('task rules', () => {
  const addTask = (user: string, owner: string, nodeKey: string, status = 'todo', reason: string | null = null) =>
    f.as(user, () =>
      f.q(
        `insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, status, blocked_reason)
         values ($1, $2, 'task', $3, $4, $5, $6) returning id`,
        [f.space, f.node[nodeKey], f.mid[owner], f.mid[user], status, reason],
      ),
    );

  it('needs a reason to block a task', async () => {
    await expect(addTask(U.HA, U.MA, 'A1', 'blocked', null)).rejects.toThrow(/tasks_blocked_needs_reason/);
    await expect(addTask(U.HA, U.MA, 'A1', 'blocked', '   ')).rejects.toThrow(/tasks_blocked_needs_reason/);
    const [t] = await addTask(U.HA, U.MA, 'A1');
    await expect(
      f.as(U.MA, () => f.q(`update tasks set status = 'blocked' where id = $1`, [t.id])),
    ).rejects.toThrow(/tasks_blocked_needs_reason/);
    await f.as(U.MA, () => f.q(`update tasks set status = 'blocked', blocked_reason = 'Vendor silent' where id = $1 returning id`, [t.id]));
    expect((await f.q('select status from tasks where id = $1', [t.id]))[0].status).toBe('blocked');
  });

  it('clears the reason once the task is unblocked', async () => {
    const [t] = await addTask(U.HA, U.MA, 'A1', 'blocked', 'Waiting on approval');
    await f.as(U.MA, () => f.q(`update tasks set status = 'doing' where id = $1 returning id`, [t.id]));
    expect((await f.q('select blocked_reason from tasks where id = $1', [t.id]))[0].blocked_reason).toBeNull();
  });

  it('caps notes at 4000 characters', async () => {
    const [t] = await addTask(U.HA, U.MA, 'A1');
    await expect(
      f.as(U.HA, () => f.q('update tasks set notes = $2 where id = $1', [t.id, 'x'.repeat(4001)])),
    ).rejects.toThrow(/tasks_notes_length/);
  });

  it('does not let a task be moved into a team the mover cannot see', async () => {
    // MA's own task, so MA has full rights on it; MA cannot see team B.
    const [t] = await addTask(U.MA, U.MA, 'A1');
    await expect(
      f.as(U.MA, () => f.q('update tasks set node_id = $2 where id = $1', [t.id, f.node.B1])),
    ).rejects.toThrow(/cannot see/);
    // Within MA's own branch it is fine.
    await f.as(U.MA, () => f.q('update tasks set node_id = $2 where id = $1 returning id', [t.id, f.node.A]));
    expect((await f.q('select node_id from tasks where id = $1', [t.id]))[0].node_id).toBe(f.node.A);
  });
});
