-- Private messages between two members of a space, end-to-end encrypted.
--
-- The browser encrypts every message (and every file) before it is sent; this
-- database only ever holds ciphertext. What it can see, and the app says so:
-- who messaged whom, when, and how long each message is. It cannot read the
-- text, the file names or the files.
--
--   * user_public_keys: one public key per person, readable by people who share
--     a space with them.
--   * user_key_backups: the private key wrapped with a key derived from the
--     person's passphrase (Argon2id). Readable only by its owner. Useless
--     without the passphrase, which never reaches the server.
--   * private_messages: ciphertext, nonce, the two public keys used, sender,
--     recipient, time. Only the two people in the conversation can read a row.
--     Messages cannot be edited; the sender can delete (unsend) their own.
--   * private_reads: where each person has read up to, per conversation.
--   * private-files bucket: encrypted files at dm/<space>/<sender>/<recipient>/<name>.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('due_soon', 'overdue', 'escalated', 'blocked', 'mention', 'summary', 'request', 'message'));

-- 32 bytes in libsodium's URL-safe base64 is 43 characters.
create domain public.key_b64 as text check (value ~ '^[A-Za-z0-9_-]{43}$');

create table public.user_public_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_key public.key_b64 not null,
  updated_at timestamptz not null default now()
);

create table public.user_key_backups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_key public.key_b64 not null,
  wrapped_key text not null check (char_length(wrapped_key) between 40 and 200),
  nonce text not null check (char_length(nonce) between 20 and 60),
  salt text not null check (char_length(salt) between 16 and 60),
  ops_limit integer not null check (ops_limit between 1 and 20),
  mem_limit bigint not null check (mem_limit between 8388608 and 1073741824),
  updated_at timestamptz not null default now()
);

create table public.private_messages (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  sender_member_id uuid not null,
  recipient_member_id uuid not null,
  sender_key public.key_b64 not null,
  recipient_key public.key_b64 not null,
  nonce text not null check (char_length(nonce) between 20 and 60),
  ciphertext text not null check (char_length(ciphertext) between 20 and 40000),
  created_at timestamptz not null default now(),
  check (sender_member_id <> recipient_member_id),
  foreign key (sender_member_id, space_id) references public.members (id, space_id) on delete cascade,
  foreign key (recipient_member_id, space_id) references public.members (id, space_id) on delete cascade
);
create index private_messages_pair_idx on public.private_messages (space_id, sender_member_id, recipient_member_id, created_at);
create index private_messages_recipient_idx on public.private_messages (recipient_member_id, created_at);

create table public.private_reads (
  member_id uuid not null,
  other_member_id uuid not null,
  space_id uuid not null,
  last_read_at timestamptz not null default now(),
  primary key (member_id, other_member_id),
  foreign key (member_id, space_id) references public.members (id, space_id) on delete cascade,
  foreign key (other_member_id, space_id) references public.members (id, space_id) on delete cascade
);

-- ============================================================ row-level security

alter table public.user_public_keys enable row level security;
alter table public.user_key_backups enable row level security;
alter table public.private_messages enable row level security;
alter table public.private_reads enable row level security;

-- True when the signed-in person and p_user are in at least one space together.
create function public.shares_space_with(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members a join public.members b on b.space_id = a.space_id
     where a.user_id = auth.uid() and b.user_id = p_user
  )
$$;

create policy user_public_keys_select on public.user_public_keys for select to authenticated
  using (user_id = auth.uid() or public.shares_space_with(user_id));
create policy user_public_keys_write on public.user_public_keys for insert to authenticated
  with check (user_id = auth.uid());
create policy user_public_keys_update on public.user_public_keys for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy user_key_backups_own on public.user_key_backups for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy private_messages_select on public.private_messages for select to authenticated
  using (public.my_member_id(space_id) in (sender_member_id, recipient_member_id));
create policy private_messages_insert on public.private_messages for insert to authenticated
  with check (sender_member_id = public.my_member_id(space_id));
create policy private_messages_delete on public.private_messages for delete to authenticated
  using (sender_member_id = public.my_member_id(space_id));

create policy private_reads_own on public.private_reads for all to authenticated
  using (member_id = public.my_member_id(space_id))
  with check (member_id = public.my_member_id(space_id));

-- The server stamps the time and keeps the public keys honest: a message must
-- use the sender's own current key, and the recipient's current key.
create function public.private_messages_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_theirs text;
begin
  new.created_at := now();
  if auth.uid() is not null then
    if new.sender_key is distinct from (select public_key from public.user_public_keys where user_id = auth.uid()) then
      raise exception 'your encryption key has changed on another device; reload to use it';
    end if;
    select k.public_key into v_theirs
      from public.user_public_keys k join public.members m on m.user_id = k.user_id
     where m.id = new.recipient_member_id;
    if v_theirs is null then
      raise exception 'they have not turned on private messages yet';
    end if;
    if new.recipient_key is distinct from v_theirs then
      raise exception 'their encryption key has changed; reload and check the safety code';
    end if;
  end if;
  return new;
end $$;

create trigger private_messages_guard_trg
  before insert on public.private_messages
  for each row execute function public.private_messages_guard();

create function public.keys_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger user_public_keys_touch before insert or update on public.user_public_keys
  for each row execute function public.keys_touch();
create trigger user_key_backups_touch before insert or update on public.user_key_backups
  for each row execute function public.keys_touch();

-- ============================================================ alerts

-- At most one "New message" alert per sender per hour, with no content at all.
create function public.notify_private_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (space_id, member_id, kind, title, body, dedupe_key)
  values (
    new.space_id, new.recipient_member_id, 'message', 'New message', null,
    'dm:' || new.sender_member_id || ':' || to_char(date_trunc('hour', new.created_at), 'YYYY-MM-DD"T"HH24')
  )
  on conflict (member_id, dedupe_key) do nothing;
  return new;
end $$;

create trigger notify_private_message_trg
  after insert on public.private_messages
  for each row execute function public.notify_private_message();

-- ============================================================ encrypted files

-- The two members a file path belongs to, when it is dm/<space>/<sender>/<recipient>/<name>.
create function public.private_file_ok(p_name text, p_sending boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_name, '/', 1) = 'dm'
     and split_part(p_name, '/', 5) <> ''
     and exists (
       select 1 from public.members s join public.members r on r.space_id = s.space_id
        where s.space_id = public.try_uuid(split_part(p_name, '/', 2))
          and s.id = public.try_uuid(split_part(p_name, '/', 3))
          and r.id = public.try_uuid(split_part(p_name, '/', 4))
          and s.id <> r.id
          and (s.user_id = auth.uid() or (not p_sending and r.user_id = auth.uid()))
     )
$$;

insert into storage.buckets (id, name, public, file_size_limit)
values ('private-files', 'private-files', false, 11534336)
on conflict (id) do nothing;

create policy private_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'private-files' and public.private_file_ok(name, true));
create policy private_files_select on storage.objects for select to authenticated
  using (bucket_id = 'private-files' and public.private_file_ok(name, false));
create policy private_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'private-files' and public.private_file_ok(name, true));

-- ============================================================ grants and realtime

revoke all on public.user_public_keys, public.user_key_backups, public.private_messages, public.private_reads from anon;
grant select, insert, update on public.user_public_keys to authenticated;
grant select, insert, update, delete on public.user_key_backups, public.private_reads to authenticated;
grant select, insert, delete on public.private_messages to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.private_messages;
  end if;
end $$;
