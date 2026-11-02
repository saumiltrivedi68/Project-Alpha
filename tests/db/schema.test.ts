import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, SHIM } from './harness';

/**
 * Runs the real migration in an in-memory Postgres and checks the permission
 * rules as different signed-in users. Supabase's `auth` schema and roles are
 * stubbed just enough for the migration to load.
 */



const uid = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;
const U = {
  C: uid('c'), // coordinator
  HA: uid('a1'), // head of team A
  SA: uid('a2'), // sub-head under HA
  MA: uid('a3'), // member under SA
  HB: uid('b1'), // head of team B
  MB: uid('b3'), // member under HB
  OUT: uid('f0'), // signed in, in no space
  X: uid('e0'), // coordinator of a different space
  J: uid('d0'), // joins late
};

let db: PGlite;
let space: string;
let code: string;
const mid: Record<string, string> = {}; // user id -> member id
const node: Record<string, string> = {}; // key -> node id

type Row = Record<string, any>;

async function as<T>(user: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

const q = async (sql: string, params: unknown[] = []): Promise<Row[]> =>
  (await db.query<Row>(sql, params)).rows;

const addTask = (
  user: string,
  f: { node: string; owner: string | null; by?: string; title?: string; open?: boolean },
) =>
  as(user, () =>
    q(
      `insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, open_to_claim)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [
        space,
        node[f.node],
        f.title ?? 'task',
        f.owner ? mid[f.owner] : null,
        mid[f.by ?? user],
        f.open ?? false,
      ],
    ),
  );

const setSelfCreate = (on: boolean) =>
  as(U.C, () => q('update spaces set members_can_self_create = $2 where id = $1 returning id', [space, on]));

const setVisibility = (v: 'heads' | 'team') =>
  as(U.C, () => q('update spaces set tree_visibility = $2 where id = $1 returning id', [space, v]));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SHIM);
  await loadMigrations(db);

  for (const [name, id] of Object.entries(U)) {
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
      id,
      `${name.toLowerCase()}@example.com`,
      JSON.stringify({ full_name: `User ${name}` }),
    ]);
  }

  space = (await as(U.C, () => q(`select public.create_space('Fest') as id`)))[0].id;
  code = (await as(U.C, () => q('select invite_code from spaces where id = $1', [space])))[0].invite_code;
  for (const u of [U.HA, U.SA, U.MA, U.HB, U.MB]) {
    await as(u, () => q('select public.join_space($1)', [code]));
  }

  const addNode = async (key: string, name: string, parent: string | null) => {
    const rows = await as(U.C, () =>
      q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3) returning id', [space, name, parent]),
    );
    node[key] = rows[0].id;
  };
  await addNode('A', 'Team A', null);
  await addNode('A1', 'Sub A1', node.A);
  await addNode('B', 'Team B', null);
  await addNode('B1', 'Sub B1', node.B);

  const members = await as(U.C, () => q('select id, user_id from members where space_id = $1', [space]));
  for (const m of members) mid[m.user_id] = m.id;

  const place = (user: string, role: string, boss: string, nodeKey: string) =>
    as(U.C, () =>
      q('update members set role = $2, parent_member_id = $3, node_id = $4 where id = $1 returning id', [
        mid[user],
        role,
        mid[boss],
        node[nodeKey],
      ]),
    );
  await place(U.HA, 'head', U.C, 'A');
  await place(U.SA, 'sub_head', U.HA, 'A1');
  await place(U.MA, 'member', U.SA, 'A1');
  await place(U.HB, 'head', U.C, 'B');
  await place(U.MB, 'member', U.HB, 'B1');

  await as(U.C, () =>
    q(
      `update nodes set head_member_id = case id
         when $1 then $4::uuid when $2 then $5::uuid when $3 then $6::uuid end
       where id in ($1, $2, $3) returning id`,
      [node.A, node.A1, node.B, mid[U.HA], mid[U.SA], mid[U.HB]],
    ),
  );
});

afterAll(async () => {
  await db.close();
});

describe('signing up and joining', () => {
  it('creates a profile from the sign-in metadata', async () => {
    const rows = await q('select display_name from profiles where id = $1', [U.HA]);
    expect(rows[0].display_name).toBe('User HA');
  });

  it('makes the creator the coordinator', async () => {
    const rows = await as(U.C, () => q('select role, parent_member_id from members where id = $1', [mid[U.C]]));
    expect(rows[0]).toMatchObject({ role: 'coordinator', parent_member_id: null });
  });

  it('adds a newcomer as a member under the coordinator', async () => {
    await as(U.J, () => q('select public.join_space($1)', [code]));
    const rows = await as(U.J, () =>
      q('select role, parent_member_id from members where user_id = $1 and space_id = $2', [U.J, space]),
    );
    expect(rows[0]).toMatchObject({ role: 'member', parent_member_id: mid[U.C] });
  });

  it('is harmless to join twice', async () => {
    await as(U.J, () => q('select public.join_space($1)', [code]));
    const rows = await q('select count(*)::int as n from members where user_id = $1', [U.J]);
    expect(rows[0].n).toBe(1);
  });

  it('rejects a wrong invite code', async () => {
    await expect(as(U.OUT, () => q(`select public.join_space('nope')`))).rejects.toThrow(/invalid invite/);
  });

  it('keeps people who are not members out of the space', async () => {
    const out = await as(U.OUT, async () => ({
      spaces: await q('select id from spaces'),
      members: await q('select id from members'),
      nodes: await q('select id from nodes'),
    }));
    expect(out).toEqual({ spaces: [], members: [], nodes: [] });
  });
});

describe('who can see the tree', () => {
  const nodeCount = (user: string) =>
    as(user, async () => (await q('select id from nodes where space_id = $1', [space])).length);

  it('shows the whole tree to the coordinator and to heads', async () => {
    expect(await nodeCount(U.C)).toBe(4);
    expect(await nodeCount(U.HA)).toBe(4);
    expect(await nodeCount(U.HB)).toBe(4);
  });

  it('shows everyone else only their own branch', async () => {
    expect(await nodeCount(U.MA)).toBe(2); // Team A and Sub A1
    expect(await nodeCount(U.SA)).toBe(2);
    expect(await nodeCount(U.MB)).toBe(2); // Team B and Sub B1
  });

  it('shows the whole tree to the team once the coordinator opens it up', async () => {
    await setVisibility('team');
    expect(await nodeCount(U.MA)).toBe(4);
    expect(await nodeCount(U.MB)).toBe(4);
    await setVisibility('heads');
    expect(await nodeCount(U.MA)).toBe(2);
  });

  it('lets only the coordinator change the setting', async () => {
    const rows = await as(U.HA, () =>
      q(`update spaces set tree_visibility = 'team' where id = $1 returning id`, [space]),
    );
    expect(rows).toHaveLength(0);
  });

  it('lets the coordinator rename the space and move its date, and nobody else', async () => {
    const [before] = await as(U.C, () => q('select name, event_date from spaces where id = $1', [space]));
    for (const u of [U.HA, U.SA, U.MA, U.X, U.OUT]) {
      const rows = await as(u, () => q(`update spaces set name = 'Hijacked', event_date = '2030-01-01' where id = $1 returning id`, [space]));
      expect(rows).toHaveLength(0);
    }
    const moved = await as(U.C, () =>
      q(`update spaces set name = 'Renamed fest', event_date = '2026-11-20' where id = $1 returning name, event_date::text as d`, [space]),
    );
    expect(moved).toEqual([{ name: 'Renamed fest', d: '2026-11-20' }]);
    const cleared = await as(U.C, () => q('update spaces set event_date = null where id = $1 returning event_date', [space]));
    expect(cleared).toEqual([{ event_date: null }]);
    await as(U.C, () => q('update spaces set name = $2, event_date = $3 where id = $1', [space, before.name, before.event_date]));
  });
});

describe('structure and hierarchy', () => {
  it('stops members changing their own role or reporting line', async () => {
    const rows = await as(U.MA, () =>
      q(`update members set role = 'coordinator' where id = $1 returning id`, [mid[U.MA]]),
    );
    expect(rows).toHaveLength(0);
  });

  it('never lets a member row move to another space or person', async () => {
    await expect(
      as(U.C, () => q('update members set user_id = $2 where id = $1', [mid[U.MA], U.OUT])),
    ).rejects.toThrow(/cannot change/);
  });

  it('lets only the coordinator create a top-level team', async () => {
    await expect(
      as(U.HA, () => q('insert into nodes (space_id, name) values ($1, $2)', [space, 'Rogue team'])),
    ).rejects.toThrow(/row-level security/);
    const ok = await as(U.C, () =>
      q('insert into nodes (space_id, name) values ($1, $2) returning id', [space, 'Team C']),
    );
    expect(ok).toHaveLength(1);
  });

  it('lets a head add a sub-team under their own team, not under another', async () => {
    const own = await as(U.HA, () =>
      q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3) returning id', [space, 'A2', node.A]),
    );
    expect(own).toHaveLength(1);
    await expect(
      as(U.HA, () =>
        q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3)', [space, 'Sneaky', node.B]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('does not let a member add or rename teams', async () => {
    await expect(
      as(U.MA, () =>
        q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3)', [space, 'x', node.A1]),
      ),
    ).rejects.toThrow(/row-level security/);
    const rows = await as(U.MA, () =>
      q(`update nodes set name = 'renamed' where id = $1 returning id`, [node.A1]),
    );
    expect(rows).toHaveLength(0);
  });

  it('rejects a node whose parent is in a different space', async () => {
    const other = (await as(U.X, () => q(`select public.create_space('Other') as id`)))[0].id;
    await expect(
      as(U.X, () =>
        q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3)', [other, 'x', node.A]),
      ),
    ).rejects.toThrow();
  });
});

describe('creating tasks', () => {
  it('lets a head create a task for anyone below them', async () => {
    expect(await addTask(U.HA, { node: 'A1', owner: U.MA })).toHaveLength(1);
    expect(await addTask(U.HA, { node: 'A1', owner: U.SA })).toHaveLength(1);
  });

  it('lets the coordinator create a task for anyone', async () => {
    expect(await addTask(U.C, { node: 'B1', owner: U.MB })).toHaveLength(1);
  });

  it('stops a head creating tasks for another head’s people', async () => {
    await expect(addTask(U.HA, { node: 'B1', owner: U.MB })).rejects.toThrow(/row-level security/);
  });

  it('stops anyone creating a task for someone above them', async () => {
    await expect(addTask(U.MA, { node: 'A1', owner: U.HA })).rejects.toThrow(/row-level security/);
    await expect(addTask(U.SA, { node: 'A1', owner: U.C })).rejects.toThrow(/row-level security/);
  });

  it('stops anyone forging who created a task', async () => {
    await expect(addTask(U.MA, { node: 'A1', owner: U.MA, by: U.HA })).rejects.toThrow(
      /row-level security/,
    );
  });

  it('lets a member add their own task only while the space allows it', async () => {
    expect(await addTask(U.MA, { node: 'A1', owner: U.MA })).toHaveLength(1);
    await setSelfCreate(false);
    await expect(addTask(U.MA, { node: 'A1', owner: U.MA })).rejects.toThrow(/row-level security/);
    // Heads are unaffected.
    expect(await addTask(U.HA, { node: 'A1', owner: U.HA })).toHaveLength(1);
    await setSelfCreate(true);
  });

  it('stops a member putting a task in a team they cannot see', async () => {
    await expect(addTask(U.MA, { node: 'B1', owner: U.MA })).rejects.toThrow(/row-level security/);
  });
});

describe('editing tasks', () => {
  it('lets an owner change status on a task assigned from above, and nothing else', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA, title: 'assigned' });
    const upd = await as(U.MA, () =>
      q(`update tasks set status = 'doing', notes = 'started' where id = $1 returning status`, [id]),
    );
    expect(upd[0].status).toBe('doing');

    await expect(
      as(U.MA, () => q(`update tasks set due_at = '2026-12-01' where id = $1`, [id])),
    ).rejects.toThrow(/only update status/);
    await expect(
      as(U.MA, () => q(`update tasks set title = 'mine now' where id = $1`, [id])),
    ).rejects.toThrow(/only update status/);
    await expect(
      as(U.MA, () => q('update tasks set owner_member_id = $2 where id = $1', [id, mid[U.MB]])),
    ).rejects.toThrow(/only update status/);
  });

  it('lets an owner fully edit a task they created for themselves', async () => {
    const [{ id }] = await addTask(U.MA, { node: 'A1', owner: U.MA, title: 'mine' });
    const upd = await as(U.MA, () =>
      q(`update tasks set due_at = '2026-12-01', title = 'renamed' where id = $1 returning title`, [id]),
    );
    expect(upd[0].title).toBe('renamed');
  });

  it('lets people above the owner edit everything', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    for (const who of [U.SA, U.HA, U.C]) {
      const rows = await as(who, () =>
        q(`update tasks set due_at = '2026-11-20' where id = $1 returning id`, [id]),
      );
      expect(rows).toHaveLength(1);
    }
  });

  it('gives peers and other branches no edit rights', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    for (const who of [U.HB, U.MB]) {
      const rows = await as(who, () =>
        q(`update tasks set status = 'done' where id = $1 returning id`, [id]),
      );
      expect(rows).toHaveLength(0);
    }
  });

  it('hides a branch’s tasks from members of other branches', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    const seen = await as(U.MB, () => q('select id from tasks where id = $1', [id]));
    expect(seen).toHaveLength(0);
  });

  it('stamps done_at when finished and clears it when reopened', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    const done = await as(U.MA, () =>
      q(`update tasks set status = 'done' where id = $1 returning done_at`, [id]),
    );
    expect(done[0].done_at).not.toBeNull();
    const reopened = await as(U.MA, () =>
      q(`update tasks set status = 'doing' where id = $1 returning done_at`, [id]),
    );
    expect(reopened[0].done_at).toBeNull();
  });

  it('lets a head reassign within their own people but not to another branch', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    const ok = await as(U.HA, () =>
      q('update tasks set owner_member_id = $2 where id = $1 returning id', [id, mid[U.SA]]),
    );
    expect(ok).toHaveLength(1);
    await expect(
      as(U.HA, () => q('update tasks set owner_member_id = $2 where id = $1', [id, mid[U.MB]])),
    ).rejects.toThrow(/cannot assign/);
  });

  it('lets only people with full rights delete a task', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: U.MA });
    expect(await as(U.MA, () => q('delete from tasks where id = $1 returning id', [id]))).toHaveLength(0);
    expect(await as(U.HA, () => q('delete from tasks where id = $1 returning id', [id]))).toHaveLength(1);
  });
});

describe('the open board', () => {
  it('lets managers, not members, post open tasks', async () => {
    expect(await addTask(U.HA, { node: 'A1', owner: null, open: true })).toHaveLength(1);
    await expect(addTask(U.MA, { node: 'A1', owner: null, open: true })).rejects.toThrow(
      /row-level security/,
    );
  });

  it('shows open tasks to every member, even from other branches', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: null, open: true, title: 'open one' });
    const seen = await as(U.MB, () => q('select id from tasks where id = $1', [id]));
    expect(seen).toHaveLength(1);
  });

  it('lets one member claim a task, and only one', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: null, open: true });
    await as(U.MB, () => q('select public.claim_task($1)', [id]));
    const [row] = await as(U.MB, () =>
      q('select owner_member_id, open_to_claim from tasks where id = $1', [id]),
    );
    expect(row).toMatchObject({ owner_member_id: mid[U.MB], open_to_claim: false });
    await expect(as(U.MA, () => q('select public.claim_task($1)', [id]))).rejects.toThrow(
      /already been claimed/,
    );
  });

  it('keeps people outside the space from claiming', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: null, open: true });
    await expect(as(U.OUT, () => q('select public.claim_task($1)', [id]))).rejects.toThrow(
      /not a member/,
    );
  });

  it('gives a claimant status-only rights on a task a head posted', async () => {
    const [{ id }] = await addTask(U.HA, { node: 'A1', owner: null, open: true });
    await as(U.MB, () => q('select public.claim_task($1)', [id]));
    const ok = await as(U.MB, () =>
      q(`update tasks set status = 'doing' where id = $1 returning id`, [id]),
    );
    expect(ok).toHaveLength(1);
    await expect(
      as(U.MB, () => q(`update tasks set title = 'changed' where id = $1`, [id])),
    ).rejects.toThrow(/only update status/);
  });
});

describe('dependencies', () => {
  it('lets a head link a team they run, and nobody else', async () => {
    const ok = await as(U.HA, () =>
      q('insert into node_dependencies (space_id, node_id, waits_on_node_id) values ($1, $2, $3) returning id', [
        space,
        node.A1,
        node.B1,
      ]),
    );
    expect(ok).toHaveLength(1);
    await expect(
      as(U.MA, () =>
        q('insert into node_dependencies (space_id, node_id, waits_on_node_id) values ($1, $2, $3)', [
          space,
          node.A1,
          node.B,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(U.HB, () =>
        q('insert into node_dependencies (space_id, node_id, waits_on_node_id) values ($1, $2, $3)', [
          space,
          node.A1,
          node.B,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('shows a dependency only to people who can see the node it belongs to', async () => {
    const mine = await as(U.MA, () => q('select id from node_dependencies where space_id = $1', [space]));
    const theirs = await as(U.MB, () => q('select id from node_dependencies where space_id = $1', [space]));
    expect(mine.length).toBeGreaterThan(0);
    expect(theirs).toHaveLength(0);
  });

  it('refuses a node waiting on itself', async () => {
    await expect(
      as(U.C, () =>
        q('insert into node_dependencies (space_id, node_id, waits_on_node_id) values ($1, $2, $2)', [
          space,
          node.B,
        ]),
      ),
    ).rejects.toThrow();
  });
});

describe('people and spaces stay separate', () => {
  it('lets teammates see each other’s names, and strangers nothing', async () => {
    const mates = await as(U.MA, () => q('select id from profiles where id = $1', [U.HA]));
    expect(mates).toHaveLength(1);
    const stranger = await as(U.MA, () => q('select id from profiles where id = $1', [U.OUT]));
    expect(stranger).toHaveLength(0);
  });

  it('keeps one space’s data invisible to another space’s coordinator', async () => {
    const seen = await as(U.X, async () => ({
      spaces: (await q('select name from spaces')).map((r) => r.name),
      nodes: await q('select id from nodes where space_id = $1', [space]),
      tasks: await q('select id from tasks where space_id = $1', [space]),
    }));
    expect(seen.spaces).toEqual(['Other']);
    expect(seen.nodes).toHaveLength(0);
    expect(seen.tasks).toHaveLength(0);
  });
});
