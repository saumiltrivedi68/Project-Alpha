import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0003_checklists_attachments.sql, tested as different signed-in users. */

let f: Fest;
let assigned: string; // HA gave this task to MA, so MA has status-only rights
let own: string; // MA's own task
let openTask: string; // on the open board in A1

beforeAll(async () => {
  f = await setupFest();
  const add = (by: string, owner: string | null, open = false) =>
    f.as(by, () =>
      f.q(
        `insert into tasks (space_id, node_id, title, owner_member_id, created_by_member_id, open_to_claim)
         values ($1, $2, 'task', $3, $4, $5) returning id`,
        [f.space, f.node.A1, owner ? f.mid[owner] : null, f.mid[by], open],
      ),
    );
  assigned = (await add(U.HA, U.MA))[0].id;
  own = (await add(U.MA, U.MA))[0].id;
  openTask = (await add(U.HA, null, true))[0].id;
});

afterAll(async () => {
  await f.db.close();
});

const addItem = (user: string, task: string, text = 'Call the vendor') =>
  f.as(user, () =>
    f.q('insert into task_checklist_items (task_id, space_id, text) values ($1, $2, $3) returning id', [task, f.space, text]),
  );
const items = (user: string, task: string) =>
  f.as(user, () => f.q('select id, text, done from task_checklist_items where task_id = $1', [task]));

describe('checklists', () => {
  it('lets people with full rights add items, and not an owner of work from above', async () => {
    await addItem(U.HA, assigned);
    await expect(addItem(U.MA, assigned)).rejects.toThrow(/row-level security/);
    await addItem(U.MA, own, 'Draft the list');
    expect(await items(U.MA, own)).toHaveLength(1);
  });

  it('lets that owner tick items but not rename them', async () => {
    const [item] = await items(U.MA, assigned);
    await f.as(U.MA, () => f.q('update task_checklist_items set done = true where id = $1 returning id', [item.id]));
    expect((await items(U.HA, assigned))[0].done).toBe(true);
    await expect(
      f.as(U.MA, () => f.q(`update task_checklist_items set text = 'Changed' where id = $1`, [item.id])),
    ).rejects.toThrow(/tick items on this task, but not change them/);
  });

  it('lets only full rights remove items', async () => {
    const [item] = await addItem(U.HA, assigned, 'Removable');
    expect(await f.as(U.MA, () => f.q('delete from task_checklist_items where id = $1 returning id', [item.id]))).toEqual([]);
    expect(await f.as(U.HA, () => f.q('delete from task_checklist_items where id = $1 returning id', [item.id]))).toHaveLength(1);
  });

  it('hides a branch’s checklists from other branches, but not open-board ones', async () => {
    expect(await items(U.MB, assigned)).toEqual([]);
    expect(await f.as(U.MB, () => f.q('update task_checklist_items set done = false where task_id = $1 returning id', [assigned]))).toEqual([]);
    await addItem(U.HA, openTask, 'Bring tape');
    expect(await items(U.MB, openTask)).toHaveLength(1);
  });

  it('refuses an empty item', async () => {
    await expect(addItem(U.HA, assigned, '   ')).rejects.toThrow(/check/);
  });
});

describe('attachments', () => {
  const upload = (user: string, name: string) =>
    f.as(user, () => f.q(`insert into storage.objects (bucket_id, name) values ('attachments', $1) returning id`, [name]));
  const record = (user: string, task: string, path: string) =>
    f.as(user, () =>
      f.q(
        `insert into task_attachments (task_id, space_id, path, name, size_bytes, mime, uploaded_by_member_id)
         values ($1, $2, $3, 'quote.pdf', 2048, 'application/pdf', $4) returning id`,
        [task, f.space, path, f.mid[user]],
      ),
    );
  const pathFor = (task: string, file = 'quote.pdf') => `${f.space}/${task}/${file}`;

  it('lets the owner of work from above attach a file', async () => {
    await upload(U.MA, pathFor(assigned));
    await record(U.MA, assigned, pathFor(assigned));
    expect(await f.as(U.HA, () => f.q('select id from task_attachments where task_id = $1', [assigned]))).toHaveLength(1);
  });

  it('keeps people without edit rights from uploading, even when they can read the task', async () => {
    // HB heads another team, so sees the whole tree and can read the task, but may not edit it.
    expect(await f.as(U.HB, () => f.q('select id from tasks where id = $1', [assigned]))).toHaveLength(1);
    await expect(
      f.as(U.HB, () => f.q(`insert into storage.objects (bucket_id, name) values ('attachments', $1)`, [pathFor(assigned, 'other.pdf')])),
    ).rejects.toThrow(/row-level security/);
  });

  it('keeps other branches from reading a task’s files', async () => {
    expect(await f.as(U.MB, () => f.q('select id from storage.objects where name = $1', [pathFor(assigned)]))).toEqual([]);
    expect(await f.as(U.MB, () => f.q('select id from task_attachments where task_id = $1', [assigned]))).toEqual([]);
    expect(await f.as(U.HA, () => f.q('select id from storage.objects where name = $1', [pathFor(assigned)]))).toHaveLength(1);
  });

  it('refuses a path that does not match the task’s space', async () => {
    const wrong = `00000000-0000-4000-8000-000000000999/${assigned}/sneaky.pdf`;
    await expect(upload(U.MA, wrong)).rejects.toThrow(/row-level security/);
    await expect(record(U.MA, assigned, wrong)).rejects.toThrow(/row-level security/);
  });

  it('lets the uploader or someone with full rights remove a file, and no one else', async () => {
    const path = pathFor(assigned, 'photo.jpg');
    await upload(U.MA, path);
    const [row] = await record(U.MA, assigned, path);
    // HB can read the task and its files but neither uploaded this one nor has full rights.
    expect(await f.as(U.HB, () => f.q('select id from task_attachments where id = $1', [row.id]))).toHaveLength(1);
    expect(await f.as(U.HB, () => f.q('delete from task_attachments where id = $1 returning id', [row.id]))).toEqual([]);
    expect(await f.as(U.HB, () => f.q('delete from storage.objects where name = $1 returning id', [path]))).toEqual([]);
    expect(await f.as(U.MA, () => f.q('delete from storage.objects where name = $1 returning id', [path]))).toHaveLength(1);
    expect(await f.as(U.MA, () => f.q('delete from task_attachments where id = $1 returning id', [row.id]))).toHaveLength(1);
  });

  it('removes a task’s checklist and attachment rows with the task', async () => {
    await f.as(U.HA, () => f.q('delete from tasks where id = $1 returning id', [assigned]));
    expect(await f.q('select id from task_checklist_items where task_id = $1', [assigned])).toEqual([]);
    expect(await f.q('select id from task_attachments where task_id = $1', [assigned])).toEqual([]);
  });
});
