-- Event day: the run of show, and phone numbers for the contact sheet.
--
--   * run_of_show: what happens when and where, and which team runs it.
--     Everyone in the space can read it. The coordinator, and the heads of
--     the team running an item or of any team above it, add, change and
--     remove items. The person named as running an item can also change its
--     status and note (live, done, delayed) and nothing else.
--   * members.phone: shared only if the person adds it themselves, through
--     set_my_phone(). Nobody else can set or change someone's number, the
--     coordinator included. Everyone in the space can see a shared number.

create table public.run_of_show (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  node_id uuid,
  owner_member_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  place text check (char_length(place) <= 120),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'upcoming' check (status in ('upcoming', 'live', 'done', 'delayed', 'cancelled')),
  note text check (char_length(note) <= 300),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  foreign key (node_id, space_id) references public.nodes (id, space_id) on delete set null (node_id),
  foreign key (owner_member_id, space_id) references public.members (id, space_id) on delete set null (owner_member_id)
);
create index run_of_show_space_idx on public.run_of_show (space_id, starts_at);

alter table public.run_of_show enable row level security;

-- Coordinator for items no team runs; otherwise whoever may edit that team.
create function public.can_edit_run(p_space uuid, p_node uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_node is null then public.my_role(p_space) = 'coordinator'
    else public.can_edit_node(p_space, p_node)
  end
$$;

create policy run_of_show_select on public.run_of_show for select to authenticated
  using (public.is_space_member(space_id));
create policy run_of_show_insert on public.run_of_show for insert to authenticated
  with check (public.can_edit_run(space_id, node_id));
create policy run_of_show_update on public.run_of_show for update to authenticated
  using (public.can_edit_run(space_id, node_id) or owner_member_id = public.my_member_id(space_id))
  with check (public.can_edit_run(space_id, node_id) or owner_member_id = public.my_member_id(space_id));
create policy run_of_show_delete on public.run_of_show for delete to authenticated
  using (public.can_edit_run(space_id, node_id));

create function public.run_of_show_guard() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is not null and new.space_id <> old.space_id then
    raise exception 'an item cannot move to another space';
  end if;
  -- The person running an item, without rights over its team, may only update its status and note.
  if auth.uid() is not null and not public.can_edit_run(old.space_id, old.node_id) then
    if new.title <> old.title or new.place is distinct from old.place or new.starts_at <> old.starts_at
       or new.ends_at is distinct from old.ends_at or new.node_id is distinct from old.node_id
       or new.owner_member_id is distinct from old.owner_member_id then
      raise exception 'you can only change the status and note of an item you run';
    end if;
  end if;
  return new;
end $$;

create trigger run_of_show_guard_trg
  before update on public.run_of_show
  for each row execute function public.run_of_show_guard();

revoke all on public.run_of_show from anon;
grant select, insert, update, delete on public.run_of_show to authenticated;

-- ============================================================ phone numbers

alter table public.members add column phone text
  check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{5,19}$');

create function public.members_phone_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and new.phone is distinct from old.phone and old.user_id <> auth.uid() then
    raise exception 'only you can share or change your phone number';
  end if;
  return new;
end $$;

create trigger members_phone_guard_trg
  before update on public.members
  for each row execute function public.members_phone_guard();

-- Members cannot update their own row (the coordinator manages roles), so
-- sharing a number goes through this, which touches nothing else.
create function public.set_my_phone(p_space uuid, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.members
     set phone = nullif(btrim(coalesce(p_phone, '')), '')
   where space_id = p_space and user_id = auth.uid();
  if not found then
    raise exception 'not a member of this space';
  end if;
end $$;

revoke execute on function public.set_my_phone(uuid, text) from public, anon;
grant execute on function public.set_my_phone(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.run_of_show;
  end if;
end $$;
