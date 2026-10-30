-- Sangam 0003: checklists inside tasks, and file and photo attachments.
--
--   * Anyone who can read a task can read its checklist and attachments.
--   * People with full rights on a task add, rename and remove checklist items.
--     An owner whose task came from above may only tick items done or undone.
--   * Anyone who may edit a task (fully or status only) may attach a file.
--     Full rights, or having uploaded it, lets you remove it.
--   * Files live in the private "attachments" storage bucket at
--     <space id>/<task id>/<file>, and storage applies the same rules.

alter table public.tasks add constraint tasks_id_space_key unique (id, space_id);

-- ============================================================ helpers

-- Mirrors the tasks_select policy, for use where a policy needs it by id.
create function public.can_read_task(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select public.node_visible(t.space_id, t.node_id)
        or t.owner_member_id = public.my_member_id(t.space_id)
        or (t.open_to_claim and public.is_space_member(t.space_id))
      from public.tasks t
     where t.id = p_task
  ), false)
$$;

-- 'full' | 'status' | 'none' for the signed-in person on a task, by id.
create function public.task_right(p_task uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select public.task_edit_right(t.space_id, t.owner_member_id, t.created_by_member_id)
      from public.tasks t
     where t.id = p_task
  ), 'none')
$$;

create function public.try_uuid(p text) returns uuid
language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- The task a storage path belongs to, or null when the path is not
-- <space id>/<task id>/<file> for a task that really is in that space.
create function public.attachment_task(p_name text) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id
    from public.tasks t
   where t.id = public.try_uuid(split_part(p_name, '/', 2))
     and t.space_id = public.try_uuid(split_part(p_name, '/', 1))
     and split_part(p_name, '/', 3) <> ''
$$;

-- ============================================================ checklists

create table public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  space_id uuid not null references public.spaces (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 200),
  done boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete cascade
);
create index checklist_task_idx on public.task_checklist_items (task_id);
create index checklist_space_idx on public.task_checklist_items (space_id);

create function public.checklist_guard() returns trigger
language plpgsql as $$
begin
  if new.task_id <> old.task_id or new.space_id <> old.space_id then
    raise exception 'a checklist item cannot move to another task';
  end if;
  if auth.uid() is not null
     and public.task_right(old.task_id) = 'status'
     and (new.text <> old.text or new.sort <> old.sort) then
    raise exception 'you can tick items on this task, but not change them';
  end if;
  return new;
end $$;

create trigger checklist_guard_trg
  before update on public.task_checklist_items
  for each row execute function public.checklist_guard();

alter table public.task_checklist_items enable row level security;

create policy checklist_select on public.task_checklist_items for select to authenticated
  using (public.can_read_task(task_id));
create policy checklist_insert on public.task_checklist_items for insert to authenticated
  with check (public.task_right(task_id) = 'full');
create policy checklist_update on public.task_checklist_items for update to authenticated
  using (public.task_right(task_id) <> 'none')
  with check (public.task_right(task_id) <> 'none');
create policy checklist_delete on public.task_checklist_items for delete to authenticated
  using (public.task_right(task_id) = 'full');

-- ============================================================ attachments

create table public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  space_id uuid not null references public.spaces (id) on delete cascade,
  path text not null unique,
  name text not null check (char_length(name) between 1 and 200),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  mime text not null default 'application/octet-stream',
  uploaded_by_member_id uuid,
  created_at timestamptz not null default now(),
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete cascade,
  foreign key (uploaded_by_member_id, space_id)
    references public.members (id, space_id) on delete set null (uploaded_by_member_id)
);
create index attachments_task_idx on public.task_attachments (task_id);
create index attachments_space_idx on public.task_attachments (space_id);

alter table public.task_attachments enable row level security;

create policy attachments_select on public.task_attachments for select to authenticated
  using (public.can_read_task(task_id));
create policy attachments_insert on public.task_attachments for insert to authenticated
  with check (
    public.task_right(task_id) <> 'none'
    and uploaded_by_member_id = public.my_member_id(space_id)
    and public.attachment_task(path) = task_id
  );
create policy attachments_delete on public.task_attachments for delete to authenticated
  using (
    public.task_right(task_id) = 'full'
    or uploaded_by_member_id = public.my_member_id(space_id)
  );

-- ============================================================ grants

revoke all on public.task_checklist_items, public.task_attachments from anon;
grant select, insert, update, delete on public.task_checklist_items to authenticated;
grant select, insert, delete on public.task_attachments to authenticated;

-- ============================================================ storage

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 10485760)
on conflict (id) do nothing;

create policy "attachments: read" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and public.can_read_task(public.attachment_task(name)));

create policy "attachments: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.task_right(public.attachment_task(name)) <> 'none');

create policy "attachments: remove" on storage.objects for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (
      public.task_right(public.attachment_task(name)) = 'full'
      or exists (
        select 1 from public.task_attachments a
         where a.path = storage.objects.name
           and a.uploaded_by_member_id = public.my_member_id(a.space_id)
      )
    )
  );

-- ============================================================ realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.task_checklist_items, public.task_attachments;
  end if;
end $$;
