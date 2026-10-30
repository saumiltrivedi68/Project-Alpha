-- Sangam 0005: alerts and escalation.
--
--   * generate_alerts(now) runs every hour (pg_cron) and writes notifications:
--       - the day before a task is due: its owner;
--       - once it is overdue: its owner;
--       - overdue and untouched for 2 days: the owner's boss;
--       - overdue and untouched for 4 days: the coordinator;
--       - blocked and untouched for 2 days: the boss; for 4 days: the coordinator;
--       - once a day after 7 am: a summary for every coordinator, head and sub-head
--         whose people have overdue, blocked or due-soon work;
--     Each alert has a key, so running the job twice never repeats one.
--   * An @mention in a group chat notifies the person mentioned at once.
--   * People read and mark their own notifications; nobody else can, and nobody
--     can create them by hand.
--   * Push and email go out from the app's /api/alerts/deliver endpoint, which
--     pg_net calls every hour once private.alert_config is filled in. Quiet
--     hours hold push and email back; the in-app list always has everything.
--   * Days are counted in each space's time zone (India by default).

alter table public.spaces add column timezone text not null default 'Asia/Kolkata';

-- ============================================================ tables

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  member_id uuid not null,
  kind text not null check (kind in ('due_soon', 'overdue', 'escalated', 'blocked', 'mention', 'summary')),
  title text not null,
  body text,
  task_id uuid,
  message_id uuid references public.chat_messages (id) on delete set null,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz,
  emailed_at timestamptz,
  unique (member_id, dedupe_key),
  foreign key (member_id, space_id) references public.members (id, space_id) on delete cascade,
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete set null (task_id)
);
create index notifications_member_idx on public.notifications (member_id, created_at desc);
create index notifications_undelivered_idx on public.notifications (created_at) where pushed_at is null or emailed_at is null;

create table public.alert_prefs (
  member_id uuid primary key,
  space_id uuid not null,
  email_enabled boolean not null default true,
  push_enabled boolean not null default true,
  quiet_start smallint not null default 22 check (quiet_start between 0 and 23),
  quiet_end smallint not null default 7 check (quiet_end between 0 and 23),
  foreign key (member_id, space_id) references public.members (id, space_id) on delete cascade
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ============================================================ row-level security

alter table public.notifications enable row level security;
alter table public.alert_prefs enable row level security;
alter table public.push_subscriptions enable row level security;

create policy notifications_select on public.notifications for select to authenticated
  using (member_id = public.my_member_id(space_id));
create policy notifications_update on public.notifications for update to authenticated
  using (member_id = public.my_member_id(space_id))
  with check (member_id = public.my_member_id(space_id));

create function public.notifications_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and (
       new.member_id <> old.member_id or new.space_id <> old.space_id or new.kind <> old.kind
       or new.title <> old.title or new.body is distinct from old.body
       or new.dedupe_key <> old.dedupe_key or new.created_at <> old.created_at
       or new.pushed_at is distinct from old.pushed_at or new.emailed_at is distinct from old.emailed_at) then
    raise exception 'you can only mark a notification read or unread';
  end if;
  return new;
end $$;

create trigger notifications_guard_trg
  before update on public.notifications
  for each row execute function public.notifications_guard();

create policy alert_prefs_own on public.alert_prefs for all to authenticated
  using (member_id = public.my_member_id(space_id))
  with check (member_id = public.my_member_id(space_id));

create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.notifications, public.alert_prefs, public.push_subscriptions from anon;
grant select, update on public.notifications to authenticated;
grant select, insert, update, delete on public.alert_prefs, public.push_subscriptions to authenticated;

-- ============================================================ mentions

-- True when p_member is in the group: its leader, or below the leader.
create function public.member_in_group(p_group uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.chat_groups g
      join public.members l on l.id = g.leader_member_id
     where g.id = p_group
       and l.role in ('coordinator', 'head', 'sub_head')
       and (l.id = p_member or public.is_ancestor_member(g.space_id, g.leader_member_id, p_member))
  )
$$;

create function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_author text;
begin
  if coalesce(array_length(new.mention_member_ids, 1), 0) = 0 then
    return new;
  end if;
  select coalesce(nullif(p.display_name, ''), 'Someone') into v_author
    from public.members m left join public.profiles p on p.id = m.user_id
   where m.id = new.author_member_id;
  insert into public.notifications (space_id, member_id, kind, title, body, message_id, dedupe_key)
  select new.space_id, x.id, 'mention',
         coalesce(v_author, 'Someone') || ' mentioned you',
         left(coalesce(new.body, ''), 200),
         new.id,
         'mention:' || new.id
    from unnest(new.mention_member_ids) as x(id)
   where x.id is distinct from new.author_member_id
     and public.member_in_group(new.group_id, x.id)
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end $$;

create trigger chat_mentions_trg
  after insert or update of mention_member_ids on public.chat_messages
  for each row execute function public.notify_mentions();

-- ============================================================ the hourly job

-- Writes every alert that is due at p_now. Safe to run any number of times.
-- Returns how many new notifications it wrote.
create function public.generate_alerts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
  v_rows integer;
begin
  -- Tasks with their owner, the owner's boss, and the local date in the space's time zone.
  create temporary table if not exists alert_tasks on commit drop as
    select t.id, t.space_id, t.title, t.status, t.due_at, t.updated_at,
           t.owner_member_id as owner, o.parent_member_id as boss,
           (p_now at time zone s.timezone)::date as today,
           s.timezone
      from public.tasks t
      join public.spaces s on s.id = t.space_id
      join public.members o on o.id = t.owner_member_id
     where t.status <> 'done' and t.owner_member_id is not null
    with no data;
  truncate alert_tasks;
  insert into alert_tasks
    select t.id, t.space_id, t.title, t.status, t.due_at, t.updated_at,
           t.owner_member_id, o.parent_member_id,
           (p_now at time zone s.timezone)::date,
           s.timezone
      from public.tasks t
      join public.spaces s on s.id = t.space_id
      join public.members o on o.id = t.owner_member_id
     where t.status <> 'done' and t.owner_member_id is not null;

  -- Due tomorrow: the owner.
  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, a.owner, 'due_soon', 'Due tomorrow: ' || a.title, null, a.id, 'due:' || a.id || ':' || a.due_at
    from alert_tasks a
   where a.due_at = a.today + 1
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  -- Overdue: the owner.
  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, a.owner, 'overdue', 'Overdue: ' || a.title, 'It was due on ' || to_char(a.due_at, 'FMDD Mon') || '.', a.id,
         'overdue:owner:' || a.id || ':' || a.due_at
    from alert_tasks a
   where a.due_at < a.today
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  -- Overdue and untouched since it fell due, 2 days on: the boss. 4 days on: the coordinator.
  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, a.boss, 'escalated', 'Overdue in your team: ' || a.title,
         coalesce((select nullif(p.display_name, '') from public.members m join public.profiles p on p.id = m.user_id where m.id = a.owner), 'The owner')
           || '''s task was due on ' || to_char(a.due_at, 'FMDD Mon') || ' and has not been touched since.',
         a.id, 'overdue:boss:' || a.id || ':' || a.due_at
    from alert_tasks a
   where a.boss is not null
     and a.due_at <= a.today - 2
     and (a.updated_at at time zone a.timezone)::date <= a.due_at
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, c.id, 'escalated', 'Still overdue: ' || a.title,
         'Due on ' || to_char(a.due_at, 'FMDD Mon') || ', untouched for ' || (a.today - a.due_at) || ' days, and the people above the owner have been told.',
         a.id, 'overdue:coordinator:' || a.id || ':' || a.due_at
    from alert_tasks a
    join public.members c on c.space_id = a.space_id and c.role = 'coordinator'
   where a.due_at <= a.today - 4
     and (a.updated_at at time zone a.timezone)::date <= a.due_at
     and c.id <> a.owner and c.id is distinct from a.boss
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  -- Blocked and untouched for 2 days: the boss. For 4 days: the coordinator.
  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, a.boss, 'blocked', 'Blocked for 2 days: ' || a.title,
         'Nobody has changed it since ' || to_char(a.updated_at at time zone a.timezone, 'FMDD Mon') || '. Can you help unblock it?',
         a.id, 'blocked:boss:' || a.id || ':' || (a.updated_at at time zone a.timezone)::date
    from alert_tasks a
   where a.status = 'blocked' and a.boss is not null and a.updated_at <= p_now - interval '2 days'
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  insert into public.notifications (space_id, member_id, kind, title, body, task_id, dedupe_key)
  select a.space_id, c.id, 'blocked', 'Blocked for 4 days: ' || a.title,
         'Nobody has changed it since ' || to_char(a.updated_at at time zone a.timezone, 'FMDD Mon') || '.',
         a.id, 'blocked:coordinator:' || a.id || ':' || (a.updated_at at time zone a.timezone)::date
    from alert_tasks a
    join public.members c on c.space_id = a.space_id and c.role = 'coordinator'
   where a.status = 'blocked' and a.updated_at <= p_now - interval '4 days'
     and c.id <> a.owner and c.id is distinct from a.boss
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  -- Daily summary after 7 am for each leader whose people (or they) have something needing attention.
  insert into public.notifications (space_id, member_id, kind, title, body, dedupe_key)
  select l.space_id, l.id, 'summary', 'Today in your team',
         concat_ws(', ',
           nullif(count(*) filter (where a.due_at < a.today)::text || ' overdue', '0 overdue'),
           nullif(count(*) filter (where a.status = 'blocked')::text || ' blocked', '0 blocked'),
           nullif(count(*) filter (where a.due_at between a.today and a.today + 2)::text || ' due in the next 2 days', '0 due in the next 2 days')
         ) || '.',
         'summary:' || l.id || ':' || min(a.today)
    from public.members l
    join public.spaces s on s.id = l.space_id
    join alert_tasks a on a.space_id = l.space_id
                      and (a.owner = l.id or public.is_ancestor_member(l.space_id, l.id, a.owner))
   where l.role in ('coordinator', 'head', 'sub_head')
     and extract(hour from p_now at time zone s.timezone) >= 7
     and (a.due_at < a.today or a.status = 'blocked' or a.due_at between a.today and a.today + 2)
   group by l.space_id, l.id
  on conflict (member_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  return v_count;
end $$;

-- ============================================================ delivery

-- What the delivery endpoint should send now: notifications not yet pushed or
-- emailed, from the last two days, with the recipient's address and settings.
create function public.alerts_to_deliver(p_now timestamptz default now())
returns table (
  notification_id uuid, user_id uuid, email text, title text, body text, kind text,
  space_id uuid, task_id uuid, created_at timestamptz,
  push_due boolean, email_due boolean,
  push_enabled boolean, email_enabled boolean,
  quiet_start smallint, quiet_end smallint, timezone text
)
language sql stable security definer set search_path = public as $$
  select n.id, m.user_id, u.email, n.title, n.body, n.kind, n.space_id, n.task_id, n.created_at,
         n.pushed_at is null, n.emailed_at is null,
         coalesce(p.push_enabled, true), coalesce(p.email_enabled, true),
         coalesce(p.quiet_start, 22::smallint), coalesce(p.quiet_end, 7::smallint), s.timezone
    from public.notifications n
    join public.members m on m.id = n.member_id
    join auth.users u on u.id = m.user_id
    join public.spaces s on s.id = n.space_id
    left join public.alert_prefs p on p.member_id = n.member_id
   where (n.pushed_at is null or n.emailed_at is null)
     and n.read_at is null
     and n.created_at > p_now - interval '2 days'
   order by n.created_at
$$;

create function public.mark_delivered(p_pushed uuid[], p_emailed uuid[], p_now timestamptz default now()) returns void
language sql security definer set search_path = public as $$
  update public.notifications set pushed_at = p_now where id = any (p_pushed) and pushed_at is null;
  update public.notifications set emailed_at = p_now where id = any (p_emailed) and emailed_at is null;
$$;

revoke execute on function public.generate_alerts(timestamptz), public.alerts_to_deliver(timestamptz),
  public.mark_delivered(uuid[], uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.alerts_to_deliver(timestamptz), public.mark_delivered(uuid[], uuid[], timestamptz) to service_role;
grant select, delete on public.push_subscriptions to service_role;

-- ============================================================ schedule

-- Filled in once the app is deployed (see docs/SETUP.md). Only the database owner can read it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.alert_config (
  id boolean primary key default true check (id),
  deliver_url text not null,
  secret text not null
);

create function private.run_alerts() returns void
language plpgsql security definer set search_path = public, private as $$
declare
  v_config private.alert_config;
begin
  perform public.generate_alerts(now());
  select * into v_config from private.alert_config;
  if v_config.deliver_url is not null and exists (select 1 from pg_extension where extname = 'pg_net') then
    execute 'select net.http_post(url := $1, headers := $2, body := $3)'
      using v_config.deliver_url,
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_config.secret),
            '{}'::jsonb;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('sangam-alerts', '5 * * * *', 'select private.run_alerts()');
  end if;
end $$;

-- ============================================================ realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
