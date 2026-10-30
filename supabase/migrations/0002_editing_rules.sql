-- Sangam 0002: rules the editing forms need.
--
--   * Deleting a team needs rights over the team above it (the coordinator for
--     a top-level team). Heading a team is not enough to delete it.
--   * A team cannot be moved under itself or one of its own sub-teams.
--   * Only someone above a team can change who heads it.
--   * Nobody can report to themselves or to someone below them.
--   * A space always keeps at least one coordinator.
--   * Who created a space cannot change.
--   * A blocked task needs a reason; the reason is cleared once it is unblocked.
--   * A task can only be moved to a team the person moving it can see.
--   * You can always see a team you may edit, and a new team under one you
--     head. (0001 checked a new team's visibility against the table it was
--     not in yet, so a sub-head could create a sub-team but not read it back.)

-- ============================================================ teams

drop policy nodes_select on public.nodes;
create policy nodes_select on public.nodes for select to authenticated
  using (
    public.node_visible(space_id, id)
    or public.can_edit_node(space_id, id)
    or (parent_id is not null and public.can_edit_node(space_id, parent_id))
  );

drop policy nodes_delete on public.nodes;
create policy nodes_delete on public.nodes for delete to authenticated
  using (public.can_manage_structure(space_id, parent_id));

create function public.nodes_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.space_id <> old.space_id then
    raise exception 'a team cannot move to another space';
  end if;
  if new.parent_id is distinct from old.parent_id and new.parent_id is not null then
    if new.parent_id = new.id or exists (
      with recursive up (id, parent_id) as (
        select n.id, n.parent_id from public.nodes n where n.id = new.parent_id
        union
        select n.id, n.parent_id from public.nodes n join up u on n.id = u.parent_id
      )
      select 1 from up where id = new.id
    ) then
      raise exception 'a team cannot be moved under itself or one of its own sub-teams';
    end if;
  end if;
  -- Calls with no signed-in user (the SQL editor, the service role) are not restricted.
  if auth.uid() is not null
     and new.head_member_id is distinct from old.head_member_id
     and not public.can_manage_structure(old.space_id, old.parent_id) then
    raise exception 'only someone above this team can change who heads it';
  end if;
  return new;
end $$;

create trigger nodes_guard_trg
  before update on public.nodes
  for each row execute function public.nodes_guard();

-- ============================================================ people

create or replace function public.members_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.space_id <> old.space_id or new.user_id <> old.user_id then
    raise exception 'space and user of a member cannot change';
  end if;
  if new.parent_member_id is not null
     and new.parent_member_id is distinct from old.parent_member_id
     and (new.parent_member_id = new.id
          or public.is_ancestor_member(new.space_id, new.id, new.parent_member_id)) then
    raise exception 'someone cannot report to themselves or to a person below them';
  end if;
  if old.role = 'coordinator' and new.role <> 'coordinator' and not exists (
    select 1 from public.members
     where space_id = old.space_id and role = 'coordinator' and id <> old.id
  ) then
    raise exception 'a space needs at least one coordinator';
  end if;
  return new;
end $$;

-- ============================================================ spaces

create function public.spaces_guard() returns trigger
language plpgsql as $$
begin
  if new.created_by <> old.created_by then
    raise exception 'who created a space cannot change';
  end if;
  return new;
end $$;

create trigger spaces_guard_trg
  before update on public.spaces
  for each row execute function public.spaces_guard();

-- ============================================================ tasks

alter table public.tasks
  add constraint tasks_blocked_needs_reason
    check (status <> 'blocked' or char_length(btrim(coalesce(blocked_reason, ''))) > 0),
  add constraint tasks_notes_length check (notes is null or char_length(notes) <= 4000),
  add constraint tasks_reason_length check (blocked_reason is null or char_length(blocked_reason) <= 300);

-- Same as 0001, plus: a task moves only to a team the mover can see, and a
-- reason is kept only while the task is blocked.
create or replace function public.tasks_guard() returns trigger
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
    if new.node_id <> old.node_id and not public.node_visible(old.space_id, new.node_id) then
      raise exception 'you cannot move this task to a team you cannot see';
    end if;
  end if;

  if new.status <> 'blocked' then
    new.blocked_reason := null;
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
