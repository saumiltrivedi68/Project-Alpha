-- Requests: the owner of a task asks the people above them for more time, for
-- help, or to hand the task to someone else, and one of them answers.
--
--   * Only the task's owner asks, and only while someone is above them.
--     One open request of each kind per task.
--   * The asker and everyone above them can see a request; anyone above the
--     asker can answer it. The asker can withdraw it while it is open.
--   * Approving goes through decide_request(), which makes the change (new
--     due date, new owner) as the person answering, under the same task rules
--     as editing the task by hand. A request can never do more than the
--     person approving it could do themselves, and cannot be marked approved
--     without its change being made.
--   * The asker's direct boss is alerted when asked; the asker is alerted when
--     answered.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('due_soon', 'overdue', 'escalated', 'blocked', 'mention', 'summary', 'request'));

create table public.task_requests (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  task_id uuid not null,
  kind text not null check (kind in ('extension', 'help', 'handover')),
  from_member_id uuid not null,
  note text check (char_length(note) <= 500),
  proposed_due date,
  proposed_owner_member_id uuid,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_by_member_id uuid,
  decision_note text check (char_length(decision_note) <= 500),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'extension') = (proposed_due is not null)),
  check (kind = 'handover' or proposed_owner_member_id is null),
  check (kind <> 'help' or char_length(btrim(coalesce(note, ''))) > 0),
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete cascade,
  foreign key (from_member_id, space_id) references public.members (id, space_id) on delete cascade,
  foreign key (proposed_owner_member_id, space_id)
    references public.members (id, space_id) on delete set null (proposed_owner_member_id),
  foreign key (decided_by_member_id, space_id)
    references public.members (id, space_id) on delete set null (decided_by_member_id)
);
create unique index task_requests_one_open on public.task_requests (task_id, kind) where status = 'pending';
create index task_requests_space_idx on public.task_requests (space_id, created_at desc);

-- ============================================================ row-level security

alter table public.task_requests enable row level security;

-- True when the signed-in person is above p_member in the reporting chain.
create function public.is_above(p_space uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_ancestor_member(p_space, public.my_member_id(p_space), p_member)
$$;

create policy task_requests_select on public.task_requests for select to authenticated
  using (from_member_id = public.my_member_id(space_id) or public.is_above(space_id, from_member_id));

create policy task_requests_insert on public.task_requests for insert to authenticated
  with check (
    from_member_id = public.my_member_id(space_id)
    and status = 'pending'
    and decided_by_member_id is null and decided_at is null and decision_note is null
    and exists (
      select 1 from public.tasks t
       where t.id = task_id and t.space_id = task_requests.space_id
         and t.owner_member_id = task_requests.from_member_id and t.status <> 'done'
    )
    and exists (
      select 1 from public.members m
       where m.id = task_requests.from_member_id and m.parent_member_id is not null
    )
  );

-- The asker may withdraw; people above may answer. task_requests_guard says exactly what may change.
create policy task_requests_update on public.task_requests for update to authenticated
  using (from_member_id = public.my_member_id(space_id) or public.is_above(space_id, from_member_id))
  with check (from_member_id = public.my_member_id(space_id) or public.is_above(space_id, from_member_id));

create function public.task_requests_guard() returns trigger
language plpgsql as $$
declare
  v_task public.tasks;
  v_me uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  v_me := public.my_member_id(new.space_id);

  if tg_op = 'INSERT' then
    select * into v_task from public.tasks where id = new.task_id;
    if new.kind = 'extension' and v_task.due_at is not null and new.proposed_due <= v_task.due_at then
      raise exception 'ask for a date after the current due date';
    end if;
    if new.kind = 'handover' and new.proposed_owner_member_id = new.from_member_id then
      raise exception 'choose someone else to take the task over';
    end if;
    new.created_at := now();
    return new;
  end if;

  if new.space_id <> old.space_id or new.task_id <> old.task_id or new.kind <> old.kind
     or new.from_member_id <> old.from_member_id or new.note is distinct from old.note
     or new.proposed_due is distinct from old.proposed_due or new.created_at <> old.created_at then
    raise exception 'a request cannot be changed once sent';
  end if;
  if old.status <> 'pending' then
    raise exception 'this request has already been answered';
  end if;

  if new.status = 'withdrawn' then
    if v_me <> old.from_member_id then
      raise exception 'only the person who asked can withdraw a request';
    end if;
    if new.decided_by_member_id is not null or new.decision_note is not null
       or new.proposed_owner_member_id is distinct from old.proposed_owner_member_id then
      raise exception 'a withdrawn request has no answer';
    end if;
    new.decided_at := now();
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    if not public.is_above(new.space_id, old.from_member_id) then
      raise exception 'only someone above the person who asked can answer';
    end if;
    -- Approving changes the task, so it must go through decide_request().
    if new.status = 'approved' and coalesce(current_setting('sangam.deciding', true), '') <> old.id::text then
      raise exception 'approve a request with decide_request()';
    end if;
    if new.proposed_owner_member_id is distinct from old.proposed_owner_member_id
       and coalesce(current_setting('sangam.deciding', true), '') <> old.id::text then
      raise exception 'a request cannot be changed once sent';
    end if;
    new.decided_by_member_id := v_me;
    new.decided_at := now();
    return new;
  end if;

  raise exception 'a request can only be approved, declined or withdrawn';
end $$;

create trigger task_requests_guard_trg
  before insert or update on public.task_requests
  for each row execute function public.task_requests_guard();

-- ============================================================ answering

-- Approves or declines. Approving makes the change as the person answering, so
-- the usual task rules apply: they must be above the task's owner, and a new
-- owner must be someone they could give the task to directly.
create function public.decide_request(p_request uuid, p_approve boolean, p_note text default null, p_new_owner uuid default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_req public.task_requests;
  v_task public.tasks;
  v_owner uuid;
begin
  select * into v_req from public.task_requests where id = p_request for update;
  if not found then
    raise exception 'request not found';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'this request has already been answered';
  end if;
  if not public.is_above(v_req.space_id, v_req.from_member_id) then
    raise exception 'only someone above the person who asked can answer';
  end if;

  if p_approve then
    select * into v_task from public.tasks where id = v_req.task_id;
    if v_task.owner_member_id is distinct from v_req.from_member_id or v_task.status = 'done' then
      raise exception 'the task has changed since this request was sent';
    end if;
    if v_req.kind = 'extension' then
      update public.tasks set due_at = v_req.proposed_due where id = v_req.task_id;
      if not found then
        raise exception 'not allowed to edit this task';
      end if;
    elsif v_req.kind = 'handover' then
      v_owner := coalesce(p_new_owner, v_req.proposed_owner_member_id);
      if v_owner is null or v_owner = v_req.from_member_id then
        raise exception 'choose someone else to take the task over';
      end if;
      update public.tasks set owner_member_id = v_owner where id = v_req.task_id;
      if not found then
        raise exception 'not allowed to edit this task';
      end if;
    end if;
  end if;

  perform set_config('sangam.deciding', p_request::text, true);
  update public.task_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decision_note = nullif(btrim(coalesce(p_note, '')), ''),
         proposed_owner_member_id = case when v_owner is not null then v_owner else proposed_owner_member_id end
   where id = p_request;
  perform set_config('sangam.deciding', '', true);
end $$;

revoke execute on function public.decide_request(uuid, boolean, text, uuid) from public, anon;
grant execute on function public.decide_request(uuid, boolean, text, uuid) to authenticated;

-- ============================================================ alerts

create function public.notify_requests() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_title text;
  v_from text;
  v_boss uuid;
begin
  select t.title into v_title from public.tasks t where t.id = new.task_id;
  select coalesce(nullif(p.display_name, ''), 'Someone'), m.parent_member_id into v_from, v_boss
    from public.members m left join public.profiles p on p.id = m.user_id
   where m.id = new.from_member_id;

  if tg_op = 'INSERT' and v_boss is not null then
    insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
    values (
      new.space_id, v_boss, 'request',
      v_from || case new.kind
        when 'extension' then ' asks for more time: '
        when 'help' then ' asks for help: '
        else ' asks to hand over: ' end || coalesce(v_title, 'a task'),
      left(coalesce(new.note, ''), 200),
      new.task_id, 'request:' || new.id
    )
    on conflict (member_id, dedupe_key) do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status in ('approved', 'declined') then
    insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
    values (
      new.space_id, new.from_member_id, 'request',
      case new.status when 'approved' then 'Approved: ' else 'Declined: ' end || coalesce(v_title, 'your request'),
      left(coalesce(new.decision_note, ''), 200),
      new.task_id, 'answer:' || new.id
    )
    on conflict (member_id, dedupe_key) do nothing;
  end if;
  return new;
end $$;

create trigger notify_requests_trg
  after insert or update of status on public.task_requests
  for each row execute function public.notify_requests();

-- ============================================================ grants and realtime

revoke all on public.task_requests from anon;
grant select, insert, update on public.task_requests to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.task_requests;
  end if;
end $$;
