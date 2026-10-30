-- Sangam: spaces, reporting hierarchy, team tree, tasks, dependencies,
-- and the permission rules, enforced in the database with row-level security.
--
-- Rules this file enforces:
--   * Authority runs down the reporting chain (members.parent_member_id).
--     Someone may create and edit tasks only for people below them.
--   * An owner may update status, blocked reason and notes on a task someone
--     above assigned. On a task they created for themselves they may edit it all.
--   * Members may add tasks for themselves only if the space allows it.
--   * The tree is visible to heads and the coordinator, or to the whole team,
--     per space setting. Others see their own branch.
--   * Open-board tasks (no owner) are created by managers and claimed by any member.

-- ============================================================ tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url text
);

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  event_date date,
  tree_visibility text not null default 'heads' check (tree_visibility in ('heads', 'team')),
  members_can_self_create boolean not null default true,
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('coordinator', 'head', 'sub_head', 'member')),
  parent_member_id uuid,
  node_id uuid,
  created_at timestamptz not null default now(),
  unique (space_id, user_id),
  unique (id, space_id),
  foreign key (parent_member_id, space_id)
    references public.members (id, space_id) on delete set null (parent_member_id)
);

create table public.nodes (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(name) between 1 and 120),
  head_member_id uuid,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, space_id),
  foreign key (parent_id, space_id)
    references public.nodes (id, space_id) on delete cascade,
  foreign key (head_member_id, space_id)
    references public.members (id, space_id) on delete set null (head_member_id)
);

alter table public.members
  add foreign key (node_id, space_id)
  references public.nodes (id, space_id) on delete set null (node_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  node_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  notes text,
  owner_member_id uuid,
  created_by_member_id uuid,
  size text not null default 'M' check (size in ('S', 'M', 'L')),
  status text not null default 'todo' check (status in ('todo', 'doing', 'done', 'blocked')),
  due_at date,
  blocked_reason text,
  open_to_claim boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not open_to_claim or owner_member_id is null),
  foreign key (node_id, space_id)
    references public.nodes (id, space_id) on delete cascade,
  foreign key (owner_member_id, space_id)
    references public.members (id, space_id) on delete set null (owner_member_id),
  foreign key (created_by_member_id, space_id)
    references public.members (id, space_id) on delete set null (created_by_member_id)
);

create table public.node_dependencies (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  node_id uuid not null,
  waits_on_node_id uuid not null,
  note text,
  unique (node_id, waits_on_node_id),
  check (node_id <> waits_on_node_id),
  foreign key (node_id, space_id)
    references public.nodes (id, space_id) on delete cascade,
  foreign key (waits_on_node_id, space_id)
    references public.nodes (id, space_id) on delete cascade
);

create index members_user_idx on public.members (user_id);
create index members_space_idx on public.members (space_id);
create index nodes_space_parent_idx on public.nodes (space_id, parent_id);
create index tasks_space_node_idx on public.tasks (space_id, node_id);
create index tasks_owner_idx on public.tasks (owner_member_id);
create index deps_space_idx on public.node_dependencies (space_id);

-- ============================================================ profile on sign-up

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1),
      ''
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================ helpers
-- security definer so they can read members/nodes without re-entering the
-- row-level policies that call them.

create function public.my_member_id(p_space uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.members where space_id = p_space and user_id = auth.uid()
$$;

create function public.my_role(p_space uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where space_id = p_space and user_id = auth.uid()
$$;

create function public.is_space_member(p_space uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members where space_id = p_space and user_id = auth.uid()
  )
$$;

-- True when p_ancestor is strictly above p_member in the reporting chain.
-- `union` (not `union all`) makes the walk stop on a corrupted cycle.
create function public.is_ancestor_member(p_space uuid, p_ancestor uuid, p_member uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  with recursive chain (id, parent_id) as (
    select m.id, m.parent_member_id
      from public.members m
     where m.id = p_member and m.space_id = p_space
    union
    select m.id, m.parent_member_id
      from public.members m
      join chain c on m.id = c.parent_id
     where m.space_id = p_space
  )
  select exists (select 1 from chain where id = p_ancestor and id <> p_member)
$$;

create function public.can_see_tree(p_space uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_space_member(p_space) then
    return false;
  end if;
  if (select tree_visibility from public.spaces where id = p_space) = 'team' then
    return true;
  end if;
  return coalesce(public.my_role(p_space) in ('coordinator', 'head'), false);
end $$;

-- Heads and the coordinator (or everyone, when the space is open) see every
-- node. Others see their own node, everything below it, and the path above it.
create function public.node_visible(p_space uuid, p_node uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_mine uuid;
begin
  if not public.is_space_member(p_space) then
    return false;
  end if;
  if public.can_see_tree(p_space) then
    return true;
  end if;
  select node_id into v_mine
    from public.members
   where space_id = p_space and user_id = auth.uid();
  if v_mine is null then
    return false;
  end if;
  if p_node = v_mine then
    return true;
  end if;
  -- p_node is below v_mine
  if exists (
    with recursive up (id, parent_id) as (
      select n.id, n.parent_id from public.nodes n where n.id = p_node and n.space_id = p_space
      union
      select n.id, n.parent_id from public.nodes n join up u on n.id = u.parent_id where n.space_id = p_space
    )
    select 1 from up where id = v_mine
  ) then
    return true;
  end if;
  -- p_node is above v_mine
  return exists (
    with recursive up (id, parent_id) as (
      select n.id, n.parent_id from public.nodes n where n.id = v_mine and n.space_id = p_space
      union
      select n.id, n.parent_id from public.nodes n join up u on n.id = u.parent_id where n.space_id = p_space
    )
    select 1 from up where id = p_node
  );
end $$;

-- The coordinator, or the head of this node or any node above it.
create function public.can_edit_node(p_space uuid, p_node uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := public.my_member_id(p_space);
begin
  if v_me is null then
    return false;
  end if;
  if public.my_role(p_space) = 'coordinator' then
    return true;
  end if;
  return exists (
    with recursive up (id, parent_id, head_member_id) as (
      select n.id, n.parent_id, n.head_member_id
        from public.nodes n where n.id = p_node and n.space_id = p_space
      union
      select n.id, n.parent_id, n.head_member_id
        from public.nodes n join up u on n.id = u.parent_id where n.space_id = p_space
    )
    select 1 from up where head_member_id = v_me
  );
end $$;

-- Creating a node needs rights over its parent. A new top-level team needs the coordinator.
create function public.can_manage_structure(p_space uuid, p_parent uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if p_parent is null then
    return coalesce(public.my_role(p_space) = 'coordinator', false);
  end if;
  return public.can_edit_node(p_space, p_parent);
end $$;

-- Who may create a task for p_owner (null = open board).
create function public.can_create_task(p_space uuid, p_owner uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := public.my_member_id(p_space);
  v_role text := public.my_role(p_space);
begin
  if v_me is null then
    return false;
  end if;
  if p_owner is null then
    return v_role in ('coordinator', 'head', 'sub_head');
  end if;
  if p_owner = v_me then
    return v_role <> 'member'
      or coalesce((select members_can_self_create from public.spaces where id = p_space), false);
  end if;
  return public.is_ancestor_member(p_space, v_me, p_owner);
end $$;

-- 'full' | 'status' | 'none' for the current user on a task row.
create function public.task_edit_right(p_space uuid, p_owner uuid, p_created_by uuid)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := public.my_member_id(p_space);
  v_role text := public.my_role(p_space);
begin
  if v_me is null then
    return 'none';
  end if;
  if p_owner is null then
    return case when v_role in ('coordinator', 'head', 'sub_head') then 'full' else 'none' end;
  end if;
  if public.is_ancestor_member(p_space, v_me, p_owner) then
    return 'full';
  end if;
  if p_owner = v_me then
    return case when p_created_by = v_me then 'full' else 'status' end;
  end if;
  return 'none';
end $$;

-- ============================================================ guard triggers

create function public.members_guard() returns trigger
language plpgsql as $$
begin
  if new.space_id <> old.space_id or new.user_id <> old.user_id then
    raise exception 'space and user of a member cannot change';
  end if;
  return new;
end $$;

create trigger members_guard_trg
  before update on public.members
  for each row execute function public.members_guard();

-- Enforces what row-level security cannot: which columns an owner may touch,
-- who a task may be reassigned to, and the done_at / updated_at stamps.
-- Calls with no signed-in user (the SQL editor, the service role) are not restricted.
create function public.tasks_guard() returns trigger
language plpgsql as $$
declare
  v_right text;
begin
  if tg_op = 'UPDATE'
     and auth.uid() is not null
     and coalesce(current_setting('sangam.claiming', true), '') <> '1' then
    v_right := public.task_edit_right(old.space_id, old.owner_member_id, old.created_by_member_id);
    if v_right = 'none' then
      raise exception 'not allowed to edit this task';
    end if;
    if new.space_id <> old.space_id
       or new.created_by_member_id is distinct from old.created_by_member_id then
      raise exception 'the space and creator of a task cannot change';
    end if;
    if v_right = 'status' then
      if new.node_id <> old.node_id
         or new.title <> old.title
         or new.owner_member_id is distinct from old.owner_member_id
         or new.size <> old.size
         or new.due_at is distinct from old.due_at
         or new.open_to_claim <> old.open_to_claim then
        raise exception 'you can only update status, blocked reason and notes on this task';
      end if;
    elsif new.owner_member_id is distinct from old.owner_member_id
          and not public.can_create_task(old.space_id, new.owner_member_id) then
      raise exception 'you cannot assign this task to that person';
    end if;
  end if;

  if new.status = 'done' then
    if tg_op = 'INSERT' then
      new.done_at := now();
    elsif old.status <> 'done' then
      new.done_at := now();
    end if;
  else
    new.done_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger tasks_guard_trg
  before insert or update on public.tasks
  for each row execute function public.tasks_guard();

-- ============================================================ row-level security

alter table public.profiles enable row level security;
alter table public.spaces enable row level security;
alter table public.members enable row level security;
alter table public.nodes enable row level security;
alter table public.tasks enable row level security;
alter table public.node_dependencies enable row level security;

-- profiles: your own, and people who share a space with you
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
        from public.members a
        join public.members b on b.space_id = a.space_id
       where a.user_id = auth.uid() and b.user_id = profiles.id
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- spaces: created through create_space(); changed only by the coordinator
create policy spaces_select on public.spaces for select to authenticated
  using (public.is_space_member(id));
create policy spaces_update on public.spaces for update to authenticated
  using (public.my_role(id) = 'coordinator') with check (public.my_role(id) = 'coordinator');
create policy spaces_delete on public.spaces for delete to authenticated
  using (public.my_role(id) = 'coordinator');

-- members: joined through join_space(); roles and reporting lines set by the coordinator
create policy members_select on public.members for select to authenticated
  using (public.is_space_member(space_id));
create policy members_update on public.members for update to authenticated
  using (public.my_role(space_id) = 'coordinator')
  with check (public.my_role(space_id) = 'coordinator');
create policy members_delete on public.members for delete to authenticated
  using (
    public.my_role(space_id) = 'coordinator'
    or (user_id = auth.uid() and role <> 'coordinator')
  );

-- nodes
create policy nodes_select on public.nodes for select to authenticated
  using (public.node_visible(space_id, id));
create policy nodes_insert on public.nodes for insert to authenticated
  with check (public.can_manage_structure(space_id, parent_id));
create policy nodes_update on public.nodes for update to authenticated
  using (public.can_edit_node(space_id, id))
  with check (public.can_manage_structure(space_id, parent_id));
create policy nodes_delete on public.nodes for delete to authenticated
  using (public.can_edit_node(space_id, id));

-- dependencies
create policy deps_select on public.node_dependencies for select to authenticated
  using (public.node_visible(space_id, node_id));
create policy deps_insert on public.node_dependencies for insert to authenticated
  with check (public.can_edit_node(space_id, node_id));
create policy deps_update on public.node_dependencies for update to authenticated
  using (public.can_edit_node(space_id, node_id))
  with check (public.can_edit_node(space_id, node_id));
create policy deps_delete on public.node_dependencies for delete to authenticated
  using (public.can_edit_node(space_id, node_id));

-- tasks
create policy tasks_select on public.tasks for select to authenticated
  using (
    public.node_visible(space_id, node_id)
    or owner_member_id = public.my_member_id(space_id)
    or (open_to_claim and public.is_space_member(space_id))
  );
create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    created_by_member_id = public.my_member_id(space_id)
    and public.can_create_task(space_id, owner_member_id)
    and public.node_visible(space_id, node_id)
  );
create policy tasks_update on public.tasks for update to authenticated
  using (public.task_edit_right(space_id, owner_member_id, created_by_member_id) <> 'none')
  with check (public.task_edit_right(space_id, owner_member_id, created_by_member_id) <> 'none');
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.task_edit_right(space_id, owner_member_id, created_by_member_id) = 'full');

-- ============================================================ entry points

create function public.create_space(p_name text, p_event_date date default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_space uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into public.spaces (name, event_date, created_by)
  values (p_name, p_event_date, auth.uid())
  returning id into v_space;
  insert into public.members (space_id, user_id, role)
  values (v_space, auth.uid(), 'coordinator');
  return v_space;
end $$;

-- Joining by invite link adds you as a member under the coordinator.
-- The coordinator moves you to your real place in the hierarchy afterwards.
create function public.join_space(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_space uuid;
  v_coordinator uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select id into v_space from public.spaces where invite_code = p_code;
  if v_space is null then
    raise exception 'invalid invite link';
  end if;
  select id into v_coordinator
    from public.members
   where space_id = v_space and role = 'coordinator'
   order by created_at
   limit 1;
  insert into public.members (space_id, user_id, role, parent_member_id)
  values (v_space, auth.uid(), 'member', v_coordinator)
  on conflict (space_id, user_id) do nothing;
  return v_space;
end $$;

-- Any member may claim an open, unowned task.
create function public.claim_task(p_task uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_space uuid;
  v_me uuid;
begin
  select space_id into v_space from public.tasks where id = p_task;
  v_me := public.my_member_id(v_space);
  if v_me is null then
    raise exception 'not a member of this space';
  end if;
  perform set_config('sangam.claiming', '1', true);
  update public.tasks
     set owner_member_id = v_me, open_to_claim = false
   where id = p_task and open_to_claim and owner_member_id is null;
  if not found then
    raise exception 'this task has already been claimed';
  end if;
end $$;

-- ============================================================ grants

revoke all on public.profiles, public.spaces, public.members, public.nodes,
  public.tasks, public.node_dependencies from anon;
grant select, insert, update, delete on public.profiles, public.spaces, public.members,
  public.nodes, public.tasks, public.node_dependencies to authenticated;

revoke execute on function public.create_space(text, date), public.join_space(text),
  public.claim_task(uuid) from public, anon;
grant execute on function public.create_space(text, date), public.join_space(text),
  public.claim_task(uuid) to authenticated;

-- ============================================================ realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.tasks, public.nodes, public.node_dependencies, public.members;
  end if;
end $$;
