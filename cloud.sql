-- Path Drawer cloud saves. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
create table if not exists public.path_drawer_paths (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  mode text not null check (mode in ('match', 'skills')),
  data jsonb not null check (octet_length(data::text) < 2000000),
  updated_at timestamptz not null default now(),
  unique (user_id, mode, name)
);

alter table public.path_drawer_paths enable row level security;

drop policy if exists "read own paths" on public.path_drawer_paths;
drop policy if exists "add own paths" on public.path_drawer_paths;
drop policy if exists "change own paths" on public.path_drawer_paths;
drop policy if exists "delete own paths" on public.path_drawer_paths;
create policy "read own paths" on public.path_drawer_paths for select to authenticated using (user_id = (select auth.uid()));
create policy "add own paths" on public.path_drawer_paths for insert to authenticated with check (user_id = (select auth.uid()));
create policy "change own paths" on public.path_drawer_paths for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own paths" on public.path_drawer_paths for delete to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.path_drawer_paths to authenticated;
