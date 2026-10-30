import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0004_group_chats.sql, tested as different signed-in users. */

let f: Fest;
const group: Record<string, string> = {}; // leader user id -> group id

beforeAll(async () => {
  f = await setupFest();
  for (const g of await f.q('select g.id, m.user_id from chat_groups g join members m on m.id = g.leader_member_id')) {
    group[g.user_id] = g.id;
  }
});

afterAll(async () => {
  await f.db.close();
});

const post = (user: string, leader: string, body: string, extra: Record<string, unknown> = {}) =>
  f.as(user, () =>
    f.q(
      `insert into chat_messages (group_id, space_id, author_member_id, body, reply_to_id)
       values ($1, $2, $3, $4, $5) returning id`,
      [group[leader], f.space, f.mid[user], body, extra.replyTo ?? null],
    ),
  );
const read = (user: string, leader: string) =>
  f.as(user, () => f.q('select id, body, deleted_at, edited_at, pinned_at from chat_messages where group_id = $1 order by created_at', [group[leader]]));

describe('groups', () => {
  it('gives every coordinator, head and sub-head a group, and nobody else', async () => {
    expect(Object.keys(group).sort()).toEqual([U.C, U.HA, U.SA, U.HB].sort());
  });

  it('makes a group as soon as someone becomes a leader', async () => {
    await f.as(U.C, () => f.q(`update members set role = 'sub_head' where id = $1 returning id`, [f.mid[U.MB]]));
    expect(await f.q('select id from chat_groups where leader_member_id = $1', [f.mid[U.MB]])).toHaveLength(1);
    await f.as(U.C, () => f.q(`update members set role = 'member' where id = $1 returning id`, [f.mid[U.MB]]));
  });

  it('holds the leader and everyone below them, not the people above', async () => {
    const groupsOf = async (user: string) =>
      (await f.as(user, () => f.q('select id from chat_groups'))).map((g) => g.id).sort();
    expect(await groupsOf(U.MA)).toEqual([group[U.C], group[U.HA], group[U.SA]].sort());
    expect(await groupsOf(U.MB)).toEqual([group[U.C], group[U.HB]].sort());
    expect(await groupsOf(U.HA)).toEqual([group[U.C], group[U.HA]].sort()); // not SA's group, which is below HA
    expect(await groupsOf(U.OUT)).toEqual([]);
  });
});

describe('messages', () => {
  it('lets group members post and read, and keeps everyone else out', async () => {
    await post(U.MA, U.HA, 'Barricade vendor called back');
    expect((await read(U.HA, U.HA)).map((m) => m.body)).toContain('Barricade vendor called back');
    expect(await read(U.MB, U.HA)).toEqual([]);
    expect(await read(U.OUT, U.HA)).toEqual([]);
    await expect(post(U.MB, U.HA, 'Sneaking in')).rejects.toThrow(/row-level security/);
  });

  it('refuses to post as somebody else', async () => {
    await expect(
      f.as(U.MA, () =>
        f.q('insert into chat_messages (group_id, space_id, author_member_id, body) values ($1, $2, $3, $4)', [group[U.HA], f.space, f.mid[U.SA], 'Pretending']),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('lets only the author edit, and marks the edit', async () => {
    const [m] = await post(U.MA, U.HA, 'Truck at 4');
    await f.as(U.MA, () => f.q(`update chat_messages set body = 'Truck at 5' where id = $1 returning id`, [m.id]));
    const after = (await read(U.HA, U.HA)).find((x) => x.id === m.id)!;
    expect(after).toMatchObject({ body: 'Truck at 5' });
    expect(after.edited_at).not.toBeNull();
    await expect(
      f.as(U.HA, () => f.q(`update chat_messages set body = 'Changed by the head' where id = $1`, [m.id])),
    ).rejects.toThrow(/only the author/);
    expect(await f.as(U.MB, () => f.q(`update chat_messages set body = 'x' where id = $1 returning id`, [m.id]))).toEqual([]);
  });

  it('deletes by keeping the place and wiping the text, and never brings it back', async () => {
    const [m] = await post(U.MA, U.HA, 'Wrong group, sorry');
    await expect(f.as(U.HA, () => f.q('update chat_messages set deleted_at = now() where id = $1', [m.id]))).rejects.toThrow(/only the author/);
    await f.as(U.MA, () => f.q('update chat_messages set deleted_at = now() where id = $1 returning id', [m.id]));
    const after = (await read(U.HA, U.HA)).find((x) => x.id === m.id)!;
    expect(after.body).toBeNull();
    expect(after.deleted_at).not.toBeNull();
    await expect(
      f.as(U.MA, () => f.q(`update chat_messages set deleted_at = null, body = 'Back' where id = $1`, [m.id])),
    ).rejects.toThrow(/cannot be brought back/);
  });

  it('lets only the leader pin', async () => {
    const [m] = await post(U.MA, U.HA, 'Load-in is at 2 pm');
    await expect(f.as(U.MA, () => f.q('update chat_messages set pinned_at = now() where id = $1', [m.id]))).rejects.toThrow(/only the group leader/);
    await f.as(U.HA, () => f.q('update chat_messages set pinned_at = now() where id = $1 returning id', [m.id]));
    expect((await read(U.MA, U.HA)).find((x) => x.id === m.id)!.pinned_at).not.toBeNull();
  });

  it('only replies within the same group', async () => {
    const [inHB] = await post(U.HB, U.HB, 'Team B only');
    await expect(post(U.HA, U.HA, 'Reply across groups', { replyTo: inHB.id })).rejects.toThrow(/same group/);
    const [inHA] = await post(U.HA, U.HA, 'Question');
    expect(await post(U.MA, U.HA, 'Answer', { replyTo: inHA.id })).toHaveLength(1);
  });
});

describe('announcements only', () => {
  it('lets only the leader post, and only the leader switch it', async () => {
    expect(await f.as(U.MA, () => f.q('update chat_groups set announcements_only = true where id = $1 returning id', [group[U.HA]]))).toEqual([]);
    await f.as(U.HA, () => f.q('update chat_groups set announcements_only = true where id = $1 returning id', [group[U.HA]]));
    await expect(post(U.MA, U.HA, 'Can I still post?')).rejects.toThrow(/row-level security/);
    expect(await post(U.HA, U.HA, 'Briefing at 6')).toHaveLength(1);
    await f.as(U.HA, () => f.q('update chat_groups set announcements_only = false where id = $1 returning id', [group[U.HA]]));
  });
});

describe('when reporting lines change', () => {
  it('drops someone moved out of the chain, and shows the new group its full history', async () => {
    await post(U.HB, U.HB, 'Earlier message in team B');
    await f.as(U.C, () => f.q('update members set parent_member_id = $2 where id = $1 returning id', [f.mid[U.MA], f.mid[U.HB]]));
    expect(await read(U.MA, U.HA)).toEqual([]);
    await expect(post(U.MA, U.HA, 'Still here?')).rejects.toThrow(/row-level security/);
    expect((await read(U.MA, U.HB)).map((m) => m.body)).toContain('Earlier message in team B');
    await f.as(U.C, () => f.q('update members set parent_member_id = $2 where id = $1 returning id', [f.mid[U.MA], f.mid[U.SA]]));
    expect((await read(U.MA, U.HA)).length).toBeGreaterThan(0);
  });

  it('closes a group to its old leader once they no longer lead', async () => {
    await f.as(U.C, () => f.q(`update members set role = 'member' where id = $1 returning id`, [f.mid[U.SA]]));
    expect(await read(U.MA, U.SA)).toEqual([]);
    await f.as(U.C, () => f.q(`update members set role = 'sub_head' where id = $1 returning id`, [f.mid[U.SA]]));
  });
});

describe('reactions and reads', () => {
  it('lets group members react, and remove only their own reactions', async () => {
    const [m] = await post(U.HA, U.HA, 'Who can do the 5 am shift?');
    const react = (user: string) =>
      f.as(user, () =>
        f.q(`insert into chat_reactions (message_id, member_id, space_id, reaction) values ($1, $2, $3, '+1') returning message_id`, [m.id, f.mid[user], f.space]),
      );
    await react(U.MA);
    await expect(react(U.MB)).rejects.toThrow(/row-level security/);
    expect(await f.as(U.HA, () => f.q(`delete from chat_reactions where message_id = $1 and member_id = $2 returning message_id`, [m.id, f.mid[U.MA]]))).toEqual([]);
    expect(await f.as(U.MA, () => f.q(`delete from chat_reactions where message_id = $1 and member_id = $2 returning message_id`, [m.id, f.mid[U.MA]]))).toHaveLength(1);
  });

  it('keeps each person’s read marker to themselves', async () => {
    await f.as(U.MA, () =>
      f.q('insert into chat_reads (group_id, member_id, space_id) values ($1, $2, $3) returning group_id', [group[U.HA], f.mid[U.MA], f.space]),
    );
    expect(await f.as(U.HA, () => f.q('select * from chat_reads where member_id = $1', [f.mid[U.MA]]))).toEqual([]);
    await expect(
      f.as(U.MB, () => f.q('insert into chat_reads (group_id, member_id, space_id) values ($1, $2, $3)', [group[U.HA], f.mid[U.MB], f.space])),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("I'm blocked", () => {
  it('blocks the task with the reason and tells the group run by the owner’s boss', async () => {
    const [t] = await f.as(U.HA, () =>
      f.q(
        `insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id) values ($1, $2, 'Barricades', $3, $4) returning id`,
        [f.space, f.node.A1, f.mid[U.MA], f.mid[U.HA]],
      ),
    );
    await expect(f.as(U.MA, () => f.q('select public.report_blocked($1, $2)', [t.id, '  ']))).rejects.toThrow(/waiting on/);
    const [r] = await f.as(U.MA, () => f.q('select public.report_blocked($1, $2) as id', [t.id, 'Vendor silent']));
    expect(r.id).not.toBeNull();
    expect((await f.q('select status, blocked_reason from tasks where id = $1', [t.id]))[0]).toEqual({ status: 'blocked', blocked_reason: 'Vendor silent' });
    const notice = (await read(U.SA, U.SA)).find((m) => m.id === r.id)!;
    expect(notice.body).toBe('Vendor silent');
    await expect(f.as(U.MB, () => f.q('select public.report_blocked($1, $2)', [t.id, 'Not mine']))).rejects.toThrow(/not allowed/);
  });
});

describe('files in chat', () => {
  const upload = (user: string, leader: string, file: string) =>
    f.as(user, () => f.q(`insert into storage.objects (bucket_id, name) values ('attachments', $1)`, [`chat/${f.space}/${group[leader]}/${file}`]));

  it('lets group members share files, and keeps everyone else out', async () => {
    await upload(U.MA, U.HA, 'stage.jpg');
    await expect(upload(U.MB, U.HA, 'sneaky.jpg')).rejects.toThrow(/row-level security/);
    expect(await f.as(U.MB, () => f.q('select id from storage.objects where name like $1', [`chat/${f.space}/${group[U.HA]}/%`]))).toEqual([]);
    expect(await f.as(U.HA, () => f.q('select id from storage.objects where name like $1', [`chat/${f.space}/${group[U.HA]}/%`]))).toHaveLength(1);
  });
});
