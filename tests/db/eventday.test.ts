import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0009_event_day.sql. */

let f: Fest;
let item: string;

beforeAll(async () => {
  f = await setupFest();
});

afterAll(async () => {
  await f.db.close();
});

const add = (user: string, node: string | null, title = 'Line check', owner: string | null = null) =>
  f.as(user, () =>
    f.q(`insert into run_of_show (space_id, node_id, title, place, starts_at, owner_member_id) values ($1, $2, $3, 'OAT', '2026-11-20T17:00:00+05:30', $4) returning id`, [
      f.space, node, title, owner ? f.mid[owner] : null,
    ]),
  );
const items = (user: string) => f.as(user, () => f.q('select id, title, status from run_of_show'));

describe('run of show', () => {
  it('the head of a team (or anyone above) adds items for it; others cannot', async () => {
    [{ id: item }] = await add(U.SA, f.node.A1, 'Line check', U.MA);
    await add(U.HA, f.node.A1, 'Sound check');
    await expect(add(U.HB, f.node.A1, 'Not mine')).rejects.toThrow(/row-level security/);
    await expect(add(U.MA, f.node.A1, 'Member')).rejects.toThrow(/row-level security/);
  });

  it('items with no team are the coordinator’s', async () => {
    await add(U.C, null, 'Gates open');
    await expect(add(U.HA, null, 'Head')).rejects.toThrow(/row-level security/);
  });

  it('everyone in the space can read it, nobody outside', async () => {
    for (const u of [U.MB, U.HB, U.MA]) expect((await items(u)).length).toBe(3);
    expect(await items(U.OUT)).toEqual([]);
  });

  it('the person running an item can set its status and note, and nothing else', async () => {
    const rows = await f.as(U.MA, () => f.q(`update run_of_show set status = 'live', note = 'Started 10 min late' where id = $1 returning status`, [item]));
    expect(rows).toEqual([{ status: 'live' }]);
    await expect(f.as(U.MA, () => f.q(`update run_of_show set starts_at = now() where id = $1`, [item]))).rejects.toThrow(/only change the status and note/);
    await expect(f.as(U.MA, () => f.q(`update run_of_show set title = 'x' where id = $1`, [item]))).rejects.toThrow(/only change the status and note/);
    expect(await f.as(U.MA, () => f.q('delete from run_of_show where id = $1 returning id', [item]))).toEqual([]);
  });

  it('someone outside the team cannot change or delete an item', async () => {
    expect(await f.as(U.HB, () => f.q(`update run_of_show set status = 'done' where id = $1 returning id`, [item]))).toEqual([]);
    expect(await f.as(U.MB, () => f.q('delete from run_of_show where id = $1 returning id', [item]))).toEqual([]);
  });

  it('the team’s head can change anything and delete', async () => {
    await f.as(U.SA, () => f.q(`update run_of_show set starts_at = '2026-11-20T17:30:00+05:30', status = 'delayed' where id = $1`, [item]));
    expect(await f.as(U.SA, () => f.q('delete from run_of_show where id = $1 returning id', [item]))).toHaveLength(1);
  });

  it('an end before the start is refused', async () => {
    await expect(
      f.as(U.C, () => f.q(`insert into run_of_show (space_id, title, starts_at, ends_at) values ($1, 'x', '2026-11-20T17:00:00Z', '2026-11-20T16:00:00Z')`, [f.space])),
    ).rejects.toThrow(/check/);
  });
});

describe('phone numbers', () => {
  const phone = async (user: string) => (await f.q('select phone from members where id = $1', [f.mid[user]]))[0].phone;

  it('a person shares their own number, and everyone in the space can see it', async () => {
    await f.as(U.MA, () => f.q(`select public.set_my_phone($1, '+91 90000 00001')`, [f.space]));
    expect(await phone(U.MA)).toBe('+91 90000 00001');
    const seen = await f.as(U.MB, () => f.q('select phone from members where id = $1', [f.mid[U.MA]]));
    expect(seen[0].phone).toBe('+91 90000 00001');
    await f.as(U.MA, () => f.q(`select public.set_my_phone($1, '')`, [f.space]));
    expect(await phone(U.MA)).toBeNull();
  });

  it('nobody else can set or change it, not even the coordinator', async () => {
    await expect(f.as(U.C, () => f.q(`update members set phone = '+91 90000 00009' where id = $1`, [f.mid[U.MA]]))).rejects.toThrow(/only you can share/);
    expect(await phone(U.MA)).toBeNull();
  });

  it('refuses something that is not a phone number', async () => {
    await expect(f.as(U.MA, () => f.q(`select public.set_my_phone($1, 'call me maybe')`, [f.space]))).rejects.toThrow(/check/);
  });

  it('only works for your own membership', async () => {
    await expect(f.as(U.OUT, () => f.q(`select public.set_my_phone($1, '+91 90000 00002')`, [f.space]))).rejects.toThrow(/not a member/);
  });
});
