-- Shared spaces: notes that several approved people work on together. Run after schema.sql.
-- Personal notes stay in their own tables with their own rules, which this does not change.

-- Who belongs where. In a schema that cannot be reached from outside, only through the functions below.
create table private.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40)
);
create table private.members (
  space_id uuid not null references private.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  role text not null default 'member' check (role in ('owner', 'member')),
  primary key (space_id, user_id)
);
create index members_user on private.members (user_id);
-- People who may get an account, until they have one.
create table private.approved (
  email text primary key check (email = lower(trim(email))),
  space_id uuid not null references private.spaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 40)
);
create index approved_space on private.approved (space_id);
alter table private.spaces enable row level security;
alter table private.members enable row level security;
alter table private.approved enable row level security;
revoke all on private.spaces, private.members, private.approved from public, anon, authenticated;

create function private.my_space_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select space_id from private.members where user_id = (select auth.uid())
$$;

-- The notes of a space, kept the same way as personal ones.
create table public.space_heads (
  space_id uuid primary key references private.spaces (id) on delete cascade,
  rev bigint not null default 0
);
create table public.space_items (
  space_id uuid not null references private.spaces (id) on delete cascade,
  kind text not null check (kind in ('thought', 'project')),
  id text not null check (length(id) between 1 and 64),
  rev bigint not null,
  data jsonb,
  updated_at timestamptz not null default now(),
  primary key (space_id, kind, id)
);
create index space_items_rev on public.space_items (space_id, rev);
alter table public.space_heads enable row level security;
alter table public.space_items enable row level security;
revoke all on public.space_heads, public.space_items from anon, authenticated, public;
grant select, insert, update on public.space_heads, public.space_items to authenticated;

create policy "member: read head" on public.space_heads for select to authenticated using (space_id in (select private.my_space_ids()));
create policy "member: add head" on public.space_heads for insert to authenticated with check (space_id in (select private.my_space_ids()));
create policy "member: change head" on public.space_heads for update to authenticated
  using (space_id in (select private.my_space_ids())) with check (space_id in (select private.my_space_ids()));
create policy "member: read items" on public.space_items for select to authenticated using (space_id in (select private.my_space_ids()));
create policy "member: add items" on public.space_items for insert to authenticated with check (space_id in (select private.my_space_ids()));
create policy "member: change items" on public.space_items for update to authenticated
  using (space_id in (select private.my_space_ids())) with check (space_id in (select private.my_space_ids()));

-- Like save_items(), for a space.
create function public.save_space_items(space uuid, base_rev bigint, changes jsonb) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  next_rev bigint;
begin
  if space not in (select private.my_space_ids()) then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  insert into public.space_heads (space_id) values (space) on conflict do nothing;
  update public.space_heads set rev = rev + 1 where space_id = space and rev = base_rev returning rev into next_rev;
  if next_rev is null then
    return null;
  end if;
  insert into public.space_items (space_id, kind, id, rev, data)
    select space, c.kind, c.id, next_rev, nullif(c.data, 'null'::jsonb)
    from jsonb_to_recordset(changes) as c (kind text, id text, data jsonb)
  on conflict (space_id, kind, id) do update set rev = excluded.rev, data = excluded.data, updated_at = now();
  return next_rev;
end $$;

-- ---------------------------------------------------------------- people

create function private.my_spaces() returns table (id uuid, name text, role text, me text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, m.role, m.name from private.members m join private.spaces s on s.id = m.space_id
  where m.user_id = (select auth.uid()) order by s.name
$$;

create function private.must_own(space uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.members m where m.space_id = space and m.user_id = auth.uid() and m.role = 'owner') then
    raise exception 'Only the owner of this space can do that.' using errcode = '42501';
  end if;
end $$;

-- Everyone in a space may see the names. Email addresses are for the owner.
create function private.people(space uuid) returns table (name text, role text, email text, joined boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  owns boolean;
begin
  select m.role = 'owner' into owns from private.members m where m.space_id = space and m.user_id = auth.uid();
  if owns is null then
    return;
  end if;
  return query
    select m.name, m.role, case when owns then u.email::text end, true
      from private.members m join auth.users u on u.id = m.user_id where m.space_id = space
    union all
    select a.name, 'member', a.email, false from private.approved a where a.space_id = space and owns
    order by 4 desc, 2 desc, 1;
end $$;

create function private.approve_person(space uuid, person_email text, person_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(trim(person_email));
  existing uuid;
begin
  perform private.must_own(space);
  if address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'That is not an email address.' using errcode = '22023';
  end if;
  select u.id into existing from auth.users u where lower(u.email) = address;
  if existing is not null then
    insert into private.members (space_id, user_id, name) values (space, existing, trim(person_name)) on conflict do nothing;
  else
    insert into private.approved (email, space_id, name) values (address, space, trim(person_name))
      on conflict (email) do update set space_id = excluded.space_id, name = excluded.name;
  end if;
end $$;

-- Takes away access to the space. A login the person already has keeps its own personal notes.
create function private.remove_person(space uuid, person_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_own(space);
  delete from private.approved a where a.space_id = space and a.email = lower(trim(person_email));
  delete from private.members m using auth.users u
    where m.space_id = space and m.role <> 'owner' and u.id = m.user_id and lower(u.email) = lower(trim(person_email));
end $$;

create function public.my_spaces() returns table (id uuid, name text, role text, me text)
language sql stable security invoker set search_path = '' as $$ select * from private.my_spaces() $$;
create function public.people(space uuid) returns table (name text, role text, email text, joined boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.people(space) $$;
create function public.approve_person(space uuid, person_email text, person_name text) returns void
language sql security invoker set search_path = '' as $$ select private.approve_person(space, person_email, person_name) $$;
create function public.remove_person(space uuid, person_email text) returns void
language sql security invoker set search_path = '' as $$ select private.remove_person(space, person_email) $$;

-- ---------------------------------------------------------------- accounts

-- The first account is the owner's. After that, only approved email addresses can get one.
drop trigger only_one_account on auth.users;
drop function private.only_one_account();
create function private.only_approved_accounts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(5253);
  if exists (select 1 from auth.users)
    and not exists (select 1 from private.approved a where a.email = lower(new.email)) then
    raise exception 'This Brain Dump is only for people its owner approved.';
  end if;
  return new;
end $$;
create trigger only_approved_accounts before insert on auth.users
  for each row execute function private.only_approved_accounts();

create function private.join_space() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with used as (delete from private.approved a where a.email = lower(new.email) returning a.space_id, a.name)
  insert into private.members (space_id, user_id, name) select used.space_id, new.id, used.name from used;
  return new;
end $$;
create trigger join_space after insert on auth.users
  for each row execute function private.join_space();

-- For the SQL Editor: select private.start_space('Our venture', 'you@example.com', 'Your name');
create function private.start_space(space_name text, owner_email text, owner_name text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  owner uuid;
  made uuid;
begin
  select u.id into strict owner from auth.users u where lower(u.email) = lower(trim(owner_email));
  insert into private.spaces (name) values (space_name) returning id into made;
  insert into private.members (space_id, user_id, name, role) values (made, owner, owner_name, 'owner');
  return made;
end $$;

-- ---------------------------------------------------------------- files

create policy "member: read files" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] in (select mine::text from private.my_space_ids() as mine));
create policy "member: add files" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] in (select mine::text from private.my_space_ids() as mine));
create policy "member: remove files" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] in (select mine::text from private.my_space_ids() as mine));

-- ---------------------------------------------------------------- who may call what

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_space_ids(), private.my_spaces(), private.people(uuid),
  private.approve_person(uuid, text, text), private.remove_person(uuid, text) to authenticated;
grant execute on function private.only_approved_accounts(), private.join_space() to supabase_auth_admin;
revoke all on function public.save_space_items(uuid, bigint, jsonb), public.my_spaces(), public.people(uuid),
  public.approve_person(uuid, text, text), public.remove_person(uuid, text) from public, anon;
grant execute on function public.save_space_items(uuid, bigint, jsonb), public.my_spaces(), public.people(uuid),
  public.approve_person(uuid, text, text), public.remove_person(uuid, text) to authenticated;
