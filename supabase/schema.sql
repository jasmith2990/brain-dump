-- Everything the online version needs in Supabase. Already applied to the project in src/config.ts.

-- One row per thought, project and settings. data is null once something was deleted.
create table public.brain_heads (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  rev bigint not null default 0
);
create table public.brain_items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('thought', 'project', 'settings')),
  id text not null check (length(id) between 1 and 64),
  rev bigint not null,
  data jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index brain_items_rev on public.brain_items (user_id, rev);

alter table public.brain_heads enable row level security;
alter table public.brain_items enable row level security;
revoke all on public.brain_heads, public.brain_items from anon, authenticated, public;
grant select, insert, update on public.brain_heads, public.brain_items to authenticated;

create policy "own head: read" on public.brain_heads for select to authenticated using ((select auth.uid()) = user_id);
create policy "own head: add" on public.brain_heads for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own head: change" on public.brain_heads for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own items: read" on public.brain_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "own items: add" on public.brain_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own items: change" on public.brain_items for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Saves a batch all at once. Returns the new revision, or null when another device saved
-- first, so the caller can fetch that change and try again.
create function public.save_items(base_rev bigint, changes jsonb) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  next_rev bigint;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.brain_heads (user_id) values (me) on conflict do nothing;
  update public.brain_heads set rev = rev + 1 where user_id = me and rev = base_rev returning rev into next_rev;
  if next_rev is null then
    return null;
  end if;
  insert into public.brain_items (user_id, kind, id, rev, data)
    select me, c.kind, c.id, next_rev, nullif(c.data, 'null'::jsonb)
    from jsonb_to_recordset(changes) as c (kind text, id text, data jsonb)
  on conflict (user_id, kind, id) do update set rev = excluded.rev, data = excluded.data, updated_at = now();
  return next_rev;
end $$;
revoke all on function public.save_items(bigint, jsonb) from public, anon;
grant execute on function public.save_items(bigint, jsonb) to authenticated;

-- This is one person's notebook: after the first account, no other can be created.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create function private.only_one_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(5253);
  if exists (select 1 from auth.users) then
    raise exception 'This Brain Dump already has its owner.';
  end if;
  return new;
end $$;
revoke all on function private.only_one_account() from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.only_one_account() to supabase_auth_admin;
create trigger only_one_account before insert on auth.users
  for each row execute function private.only_one_account();

-- Attached files: private, each under its owner's id.
insert into storage.buckets (id, name, public, file_size_limit) values ('files', 'files', false, 52428800);
create policy "own files: read" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files: remove" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
