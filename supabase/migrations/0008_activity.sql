-- Activity: a short log of what changed, written by the database itself.
--
--   * Written only by triggers: a task added, its status changed, handed to
--     someone else or given a new date; a team added; someone joining; a
--     request answered. Nobody can write, change or delete entries directly.
--   * You see an entry only if you can read what it is about: the task (by the
--     same rule as reading the task) or the team. Joining is visible to the
--     whole space.
--   * Deleting a task or team deletes its entries, so a title can never
--     outlive the right to read it.

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  actor_member_id uuid,
  kind text not null check (kind in ('task_added', 'status', 'reassigned', 'due_moved', 'team_added', 'joined', 'request_answered')),
  task_id uuid,
  node_id uuid,
  subject_member_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete cascade,
  foreign key (node_id, space_id) references public.nodes (id, space_id) on delete cascade,
  foreign key (actor_member_id, space_id) references public.members (id, space_id) on delete set null (actor_member_id),
  foreign key (subject_member_id, space_id) references public.members (id, space_id) on delete set null (subject_member_id)
);
create index activity_space_idx on public.activity (space_id, created_at desc);

alter table public.activity enable row level security;

create policy activity_select on public.activity for select to authenticated
  using (
    case
      when task_id is not null then public.can_read_task(task_id)
      when node_id is not null then public.node_visible(space_id, node_id)
      else public.is_space_member(space_id)
    end
  );

revoke all on public.activity from anon, authenticated;
grant select on public.activity to authenticated;

-- ============================================================ writers

create function public.log_task_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := public.my_member_id(new.space_id);
begin
  if tg_op = 'INSERT' then
    insert into public.activity (space_id, actor_member_id, kind, task_id, subject_member_id, detail)
    values (new.space_id, v_actor, 'task_added', new.id, new.owner_member_id,
            jsonb_build_object('title', new.title, 'open', new.open_to_claim));
    return new;
  end if;
  if new.status <> old.status then
    insert into public.activity (space_id, actor_member_id, kind, task_id, detail)
    values (new.space_id, v_actor, 'status', new.id,
            jsonb_build_object('title', new.title, 'from', old.status, 'to', new.status, 'reason', new.blocked_reason));
  end if;
  if new.owner_member_id is distinct from old.owner_member_id then
    insert into public.activity (space_id, actor_member_id, kind, task_id, subject_member_id, detail)
    values (new.space_id, v_actor, 'reassigned', new.id, new.owner_member_id,
            jsonb_build_object('title', new.title, 'claimed', old.open_to_claim and new.owner_member_id = v_actor));
  end if;
  if new.due_at is distinct from old.due_at then
    insert into public.activity (space_id, actor_member_id, kind, task_id, detail)
    values (new.space_id, v_actor, 'due_moved', new.id,
            jsonb_build_object('title', new.title, 'from', old.due_at, 'to', new.due_at));
  end if;
  return new;
end $$;

create trigger log_task_activity_trg
  after insert or update on public.tasks
  for each row execute function public.log_task_activity();

create function public.log_node_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity (space_id, actor_member_id, kind, node_id, detail)
  values (new.space_id, public.my_member_id(new.space_id), 'team_added', new.id, jsonb_build_object('name', new.name));
  return new;
end $$;

create trigger log_node_activity_trg
  after insert on public.nodes
  for each row execute function public.log_node_activity();

create function public.log_member_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity (space_id, kind, subject_member_id)
  values (new.space_id, 'joined', new.id);
  return new;
end $$;

create trigger log_member_activity_trg
  after insert on public.members
  for each row execute function public.log_member_activity();

create function public.log_request_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'pending' and new.status in ('approved', 'declined') then
    insert into public.activity (space_id, actor_member_id, kind, task_id, subject_member_id, detail)
    values (new.space_id, new.decided_by_member_id, 'request_answered', new.task_id, new.from_member_id,
            jsonb_build_object('title', (select title from public.tasks where id = new.task_id), 'request', new.kind, 'answer', new.status));
  end if;
  return new;
end $$;

create trigger log_request_activity_trg
  after update of status on public.task_requests
  for each row execute function public.log_request_activity();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.activity;
  end if;
end $$;
