import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Runs the real migrations in an in-memory Postgres so the rules can be
 * tested as different signed-in users. Supabase's `auth` schema and roles are
 * stubbed just enough for the migrations to load.
 */
export const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public to anon, authenticated;
  grant usage on schema auth to anon, authenticated;

  -- Just enough of Supabase Storage for the bucket and its policies:
  -- the buckets and objects tables, and storage.foldername as documented.
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false, file_size_limit bigint
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz default now()
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`;

/** Every migration, in file-name order. MIGRATIONS_DIR points the tests at another copy. */
export async function loadMigrations(db: PGlite): Promise<void> {
  const dir = process.env.MIGRATIONS_DIR ?? 'supabase/migrations';
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, file), 'utf8'));
  }
}

const uid = (n: string) => `00000000-0000-4000-8000-${n.padStart(12, '0')}`;

/** People in the sample fest. */
export const U = {
  C: uid('c'), // coordinator
  HA: uid('a1'), // head of team A
  SA: uid('a2'), // sub-head under HA, heads A1
  MA: uid('a3'), // member under SA, in A1
  HB: uid('b1'), // head of team B
  MB: uid('b3'), // member under HB, in B1
  OUT: uid('f0'), // signed in, in no space
};

export type Row = Record<string, any>;

export interface Fest {
  db: PGlite;
  space: string;
  /** user id -> member id */
  mid: Record<string, string>;
  /** A, A1, B, B1 -> node id */
  node: Record<string, string>;
  as: <T>(user: string, fn: () => Promise<T>) => Promise<T>;
  q: (sql: string, params?: unknown[]) => Promise<Row[]>;
}

/**
 * A space with two teams, each with a sub-team:
 *   coordinator C
 *     ├─ HA heads A ── SA heads A1 ── MA in A1
 *     └─ HB heads B ── MB in B1
 */
export async function setupFest(): Promise<Fest> {
  const db = new PGlite();
  await db.exec(SHIM);
  await loadMigrations(db);

  const q = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows;
  const as = async <T,>(user: string, fn: () => Promise<T>): Promise<T> => {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    try {
      return await fn();
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  };

  for (const [name, id] of Object.entries(U)) {
    await q('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
      id,
      `${name.toLowerCase()}@example.com`,
      JSON.stringify({ full_name: `User ${name}` }),
    ]);
  }

  const space = (await as(U.C, () => q(`select public.create_space('Fest') as id`)))[0].id as string;
  const code = (await as(U.C, () => q('select invite_code from spaces where id = $1', [space])))[0].invite_code;
  for (const u of [U.HA, U.SA, U.MA, U.HB, U.MB]) await as(u, () => q('select public.join_space($1)', [code]));

  const node: Record<string, string> = {};
  const addNode = async (key: string, name: string, parent: string | null) => {
    node[key] = (await as(U.C, () => q('insert into nodes (space_id, name, parent_id) values ($1, $2, $3) returning id', [space, name, parent])))[0].id;
  };
  await addNode('A', 'Team A', null);
  await addNode('A1', 'Sub A1', node.A);
  await addNode('B', 'Team B', null);
  await addNode('B1', 'Sub B1', node.B);

  const mid: Record<string, string> = {};
  for (const m of await q('select id, user_id from members where space_id = $1', [space])) mid[m.user_id] = m.id;

  const place = (user: string, role: string, boss: string, nodeKey: string) =>
    as(U.C, () =>
      q('update members set role = $2, parent_member_id = $3, node_id = $4 where id = $1 returning id', [mid[user], role, mid[boss], node[nodeKey]]),
    );
  await place(U.HA, 'head', U.C, 'A');
  await place(U.SA, 'sub_head', U.HA, 'A1');
  await place(U.MA, 'member', U.SA, 'A1');
  await place(U.HB, 'head', U.C, 'B');
  await place(U.MB, 'member', U.HB, 'B1');

  const setHead = (key: string, user: string) =>
    as(U.C, () => q('update nodes set head_member_id = $2 where id = $1 returning id', [node[key], mid[user]]));
  await setHead('A', U.HA);
  await setHead('A1', U.SA);
  await setHead('B', U.HB);

  return { db, space, mid, node, as, q };
}
