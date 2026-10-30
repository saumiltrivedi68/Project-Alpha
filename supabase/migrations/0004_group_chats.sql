-- Sangam 0004: group chats.
--
--   * Every leader (coordinator, head, sub-head) has one group: the leader and
--     everyone below them in the reporting chain. Membership is worked out from
--     members.parent_member_id on every read, so it follows reporting lines the
--     moment they change. Someone moved out of the chain stops seeing the group;
--     someone moved in sees its whole history.
--   * Everyone in a group can post, unless the leader makes it announcements
--     only. "I'm blocked" notices can always be posted.
--   * Only the author can edit or delete a message; a deleted message keeps its
--     place and shows "message deleted". Only the leader pins.
--   * Group chats are protected by these rules and encrypted in transit and at
--     rest by Supabase, but they are NOT end-to-end encrypted: whoever runs the
--     Supabase project can read them.

-- ============================================================ groups

create table public.chat_groups (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  leader_member_id uuid not null unique,
  announcements_only boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, space_id),
  foreign key (leader_member_id, space_id) references public.members (id, space_id) on delete cascade
);

create function public.ensure_leader_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('coordinator', 'head', 'sub_head') then
    insert into public.chat_groups (space_id, leader_member_id)
    values (new.space_id, new.id)
    on conflict (leader_member_id) do nothing;
  end if;
  return new;
end $$;

create trigger members_leader_group_trg
  after insert or update of role on public.members
  for each row execute function public.ensure_leader_group();

insert into public.chat_groups (space_id, leader_member_id)
select space_id, id from public.members where role in ('coordinator', 'head', 'sub_head')
on conflict (leader_member_id) do nothing;

-- True when the signed-in person is in the group: its leader (while they still
-- lead), or anyone below the leader in the reporting chain right now.
create function public.in_group(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.chat_groups g
      join public.members l on l.id = g.leader_member_id
     where g.id = p_group
       and l.role in ('coordinator', 'head', 'sub_head')
       and (
         l.user_id = auth.uid()
         or public.is_ancestor_member(g.space_id, g.leader_member_id, public.my_member_id(g.space_id))
       )
  )
$$;

create function public.leads_group(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.chat_groups g
      join public.members l on l.id = g.leader_member_id
     where g.id = p_group and l.user_id = auth.uid() and l.role in ('coordinator', 'head', 'sub_head')
  )
$$;

create function public.chat_groups_guard() returns trigger
language plpgsql as $$
begin
  if new.space_id <> old.space_id or new.leader_member_id <> old.leader_member_id then
    raise exception 'a group belongs to its leader and space';
  end if;
  return new;
end $$;

create trigger chat_groups_guard_trg
  before update on public.chat_groups
  for each row execute function public.chat_groups_guard();

-- ============================================================ messages

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  space_id uuid not null,
  author_member_id uuid,
  kind text not null default 'text' check (kind in ('text', 'blocked')),
  body text check (body is null or char_length(body) between 1 and 4000),
  reply_to_id uuid references public.chat_messages (id) on delete set null,
  task_id uuid,
  file_path text,
  file_name text check (file_name is null or char_length(file_name) between 1 and 200),
  file_size integer check (file_size is null or file_size between 1 and 10485760),
  file_mime text,
  mention_member_ids uuid[] not null default '{}',
  edited_at timestamptz,
  deleted_at timestamptz,
  pinned_at timestamptz,
  pinned_by_member_id uuid,
  created_at timestamptz not null default now(),
  foreign key (group_id, space_id) references public.chat_groups (id, space_id) on delete cascade,
  foreign key (author_member_id, space_id)
    references public.members (id, space_id) on delete set null (author_member_id),
  foreign key (task_id, space_id)
    references public.tasks (id, space_id) on delete set null (task_id),
  check (deleted_at is not null or body is not null or file_path is not null)
);
create index chat_messages_group_idx on public.chat_messages (group_id, created_at);
create index chat_messages_space_idx on public.chat_messages (space_id);

create function public.chat_messages_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.my_member_id(coalesce(new.space_id, old.space_id));
begin
  if tg_op = 'INSERT' then
    if new.reply_to_id is not null
       and not exists (select 1 from public.chat_messages m where m.id = new.reply_to_id and m.group_id = new.group_id) then
      raise exception 'a reply must be to a message in the same group';
    end if;
    if new.file_path is not null
       and new.file_path not like 'chat/' || new.space_id || '/' || new.group_id || '/%' then
      raise exception 'that file does not belong to this group';
    end if;
    if auth.uid() is not null and new.task_id is not null and not public.can_read_task(new.task_id) then
      raise exception 'you cannot link a task you cannot see';
    end if;
    new.edited_at := null;
    new.deleted_at := null;
    new.pinned_at := null;
    new.pinned_by_member_id := null;
    new.created_at := now();
    return new;
  end if;

  if new.group_id <> old.group_id or new.space_id <> old.space_id
     or new.author_member_id is distinct from old.author_member_id
     or new.kind <> old.kind or new.reply_to_id is distinct from old.reply_to_id
     or new.created_at <> old.created_at or new.task_id is distinct from old.task_id then
    raise exception 'only the text of a message can change';
  end if;
  if auth.uid() is null then
    return new;
  end if;

  if old.deleted_at is not null and (new.deleted_at is null or new.body is not null) then
    raise exception 'a deleted message cannot be brought back';
  end if;

  if new.body is distinct from old.body
     or new.file_path is distinct from old.file_path
     or new.mention_member_ids is distinct from old.mention_member_ids
     or new.deleted_at is distinct from old.deleted_at then
    if old.author_member_id is distinct from v_me then
      raise exception 'only the author can edit or delete a message';
    end if;
    if new.deleted_at is not null and old.deleted_at is null then
      new.deleted_at := now();
      new.body := null;
      new.file_path := null;
      new.file_name := null;
      new.file_size := null;
      new.file_mime := null;
      new.mention_member_ids := '{}';
    elsif new.body is distinct from old.body then
      new.edited_at := now();
    end if;
  end if;

  if new.pinned_at is distinct from old.pinned_at then
    if not public.leads_group(old.group_id) then
      raise exception 'only the group leader can pin messages';
    end if;
    new.pinned_by_member_id := case when new.pinned_at is null then null else v_me end;
  end if;
  return new;
end $$;

create trigger chat_messages_guard_trg
  before insert or update on public.chat_messages
  for each row execute function public.chat_messages_guard();

create function public.message_group(p_message uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select group_id from public.chat_messages where id = p_message
$$;

-- ============================================================ reactions and reads

create table public.chat_reactions (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  member_id uuid not null,
  space_id uuid not null,
  reaction text not null check (reaction in ('+1', 'seen', 'on_it', 'thanks')),
  created_at timestamptz not null default now(),
  primary key (message_id, member_id, reaction),
  foreign key (member_id, space_id) references public.members (id, space_id) on delete cascade
);

create table public.chat_reads (
  group_id uuid not null,
  member_id uuid not null,
  space_id uuid not null,
  last_read_at timestamptz not null default now(),
  primary key (group_id, member_id),
  foreign key (group_id, space_id) references public.chat_groups (id, space_id) on delete cascade,
  foreign key (member_id, space_id) references public.members (id, space_id) on delete cascade
);

-- ============================================================ row-level security

alter table public.chat_groups enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reactions enable row level security;
alter table public.chat_reads enable row level security;

create policy chat_groups_select on public.chat_groups for select to authenticated
  using (public.in_group(id));
create policy chat_groups_update on public.chat_groups for update to authenticated
  using (public.leads_group(id)) with check (public.leads_group(id));

create policy chat_messages_select on public.chat_messages for select to authenticated
  using (public.in_group(group_id));
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (
    public.in_group(group_id)
    and author_member_id = public.my_member_id(space_id)
    and (
      kind = 'blocked'
      or public.leads_group(group_id)
      or not (select g.announcements_only from public.chat_groups g where g.id = group_id)
    )
  );
create policy chat_messages_update on public.chat_messages for update to authenticated
  using (public.in_group(group_id)) with check (public.in_group(group_id));

create policy chat_reactions_select on public.chat_reactions for select to authenticated
  using (public.in_group(public.message_group(message_id)));
create policy chat_reactions_insert on public.chat_reactions for insert to authenticated
  with check (member_id = public.my_member_id(space_id) and public.in_group(public.message_group(message_id)));
create policy chat_reactions_delete on public.chat_reactions for delete to authenticated
  using (member_id = public.my_member_id(space_id));

create policy chat_reads_select on public.chat_reads for select to authenticated
  using (member_id = public.my_member_id(space_id));
create policy chat_reads_insert on public.chat_reads for insert to authenticated
  with check (member_id = public.my_member_id(space_id) and public.in_group(group_id));
create policy chat_reads_update on public.chat_reads for update to authenticated
  using (member_id = public.my_member_id(space_id))
  with check (member_id = public.my_member_id(space_id) and public.in_group(group_id));

revoke all on public.chat_groups, public.chat_messages, public.chat_reactions, public.chat_reads from anon;
grant select, update on public.chat_groups to authenticated;
grant select, insert, update on public.chat_messages to authenticated;
grant select, insert, delete on public.chat_reactions to authenticated;
grant select, insert, update on public.chat_reads to authenticated;

-- ============================================================ "I'm blocked"

-- Marks a task blocked with a reason and tells the group run by the owner's
-- boss (or the owner's own group if they lead one). Runs as the caller, so the
-- task rules decide who may block it; the notice is posted only to a group the
-- caller is in. Returns the message id, or null when no group could be told.
create function public.report_blocked(p_task uuid, p_reason text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_task public.tasks;
  v_group uuid;
  v_message uuid;
begin
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'say what the task is waiting on';
  end if;
  update public.tasks set status = 'blocked', blocked_reason = btrim(p_reason)
   where id = p_task
  returning * into v_task;
  if not found then
    raise exception 'not allowed to edit this task';
  end if;

  select g.id into v_group
    from public.members o
    join public.chat_groups g on g.leader_member_id in (o.parent_member_id, o.id)
   where o.id = v_task.owner_member_id
   order by (g.leader_member_id = o.parent_member_id) desc
   limit 1;

  if v_group is null or not public.in_group(v_group) then
    return null;
  end if;
  insert into public.chat_messages (group_id, space_id, author_member_id, kind, body, task_id)
  values (v_group, v_task.space_id, public.my_member_id(v_task.space_id), 'blocked', btrim(p_reason), v_task.id)
  returning id into v_message;
  return v_message;
end $$;

revoke execute on function public.report_blocked(uuid, text) from public, anon;
grant execute on function public.report_blocked(uuid, text) to authenticated;

-- ============================================================ files in chat

-- The group a chat file belongs to, when its path is chat/<space id>/<group id>/<file>.
create function public.chat_file_group(p_name text) returns uuid
language sql stable security definer set search_path = public as $$
  select g.id
    from public.chat_groups g
   where split_part(p_name, '/', 1) = 'chat'
     and g.id = public.try_uuid(split_part(p_name, '/', 3))
     and g.space_id = public.try_uuid(split_part(p_name, '/', 2))
     and split_part(p_name, '/', 4) <> ''
$$;

create policy "chat files: read" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.in_group(public.chat_file_group(name)));
create policy "chat files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.in_group(public.chat_file_group(name)));

-- ============================================================ realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.chat_groups, public.chat_messages, public.chat_reactions;
  end if;
end $$;
