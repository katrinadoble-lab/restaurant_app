-- =====================================================================
-- Restaurant board – database schema
-- Run ONCE in Supabase: Dashboard → SQL Editor → paste all → Run.
-- (Or let your AI apply it as a migration via the Supabase MCP.)
-- The frontend (app.js) depends on the exact table, column and
-- constraint names below. Do not rename them.
-- =====================================================================

-- ---------- 1. Tables ----------

-- One row per user. Created automatically on sign-up (trigger below).
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'user' check (char_length(display_name) between 1 and 40),
  is_admin     boolean not null default false,   -- set by hand, see bottom of file
  created_at   timestamptz not null default now()
);

-- A post about a restaurant / cafe.
create table if not exists public.posts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  address     text not null check (char_length(btrim(address)) between 1 and 200),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 4), -- paths in storage bucket "post-photos"
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint posts_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);
create index if not exists posts_created_at_idx on public.posts (created_at desc);

create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null,
  user_id    uuid not null default auth.uid(),
  body       text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint comments_post_id_fkey foreign key (post_id) references public.posts(id) on delete cascade,
  constraint comments_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);
create index if not exists comments_post_id_idx on public.comments (post_id);

-- One vote per user per post: +1 (upvote) or -1 (downvote).
create table if not exists public.votes (
  post_id    uuid not null,
  user_id    uuid not null default auth.uid(),
  value      smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id),
  constraint votes_post_id_fkey foreign key (post_id) references public.posts(id) on delete cascade,
  constraint votes_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);

-- One report per user per post. Only admins can read them.
create table if not exists public.reports (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null,
  user_id    uuid not null default auth.uid(),
  reason     text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  unique (post_id, user_id),
  constraint reports_post_id_fkey foreign key (post_id) references public.posts(id) on delete cascade,
  constraint reports_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);
create index if not exists reports_post_id_idx on public.reports (post_id);

-- ---------- 2. Functions & triggers ----------

-- Create a profile row whenever someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), 'user'), 40)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users who signed up BEFORE this script ran also need a profile.
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- Is the current user an admin? Used by the access rules below.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

-- Keep posts.updated_at current.
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists posts_set_updated_at on public.posts;
create trigger posts_set_updated_at
  before update on public.posts
  for each row execute function public.set_updated_at();

-- ---------- 3. Table permissions ----------
-- Start from nothing, then grant only what the app needs.

revoke all on public.profiles, public.posts, public.comments, public.votes, public.reports from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.posts, public.comments, public.votes to anon, authenticated;

grant insert, delete on public.posts to authenticated;
grant update (name, address, photo_paths) on public.posts to authenticated;  -- owners cannot change user_id / created_at

grant insert on public.comments to authenticated;

grant insert, delete on public.votes to authenticated;
grant update (value) on public.votes to authenticated;

grant select, insert, delete on public.reports to authenticated;

grant execute on function public.is_admin() to anon, authenticated;

-- ---------- 4. Row Level Security (who may do what) ----------

alter table public.profiles enable row level security;
alter table public.posts    enable row level security;
alter table public.comments enable row level security;
alter table public.votes    enable row level security;
alter table public.reports  enable row level security;

-- profiles: everyone can read display names. Nobody can write through the API
-- (rows come from the trigger, is_admin is set by hand in the SQL editor).
drop policy if exists "profiles: anyone can read" on public.profiles;
create policy "profiles: anyone can read" on public.profiles
  for select to anon, authenticated using (true);

-- posts
drop policy if exists "posts: anyone can read" on public.posts;
create policy "posts: anyone can read" on public.posts
  for select to anon, authenticated using (true);

drop policy if exists "posts: create own" on public.posts;
create policy "posts: create own" on public.posts
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "posts: owner edits" on public.posts;
create policy "posts: owner edits" on public.posts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "posts: owner or admin deletes" on public.posts;
create policy "posts: owner or admin deletes" on public.posts
  for delete to authenticated using (user_id = (select auth.uid()) or public.is_admin());

-- comments
drop policy if exists "comments: anyone can read" on public.comments;
create policy "comments: anyone can read" on public.comments
  for select to anon, authenticated using (true);

drop policy if exists "comments: create own" on public.comments;
create policy "comments: create own" on public.comments
  for insert to authenticated with check (user_id = (select auth.uid()));

-- votes
drop policy if exists "votes: anyone can read" on public.votes;
create policy "votes: anyone can read" on public.votes
  for select to anon, authenticated using (true);

drop policy if exists "votes: create own" on public.votes;
create policy "votes: create own" on public.votes
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "votes: change own" on public.votes;
create policy "votes: change own" on public.votes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "votes: remove own" on public.votes;
create policy "votes: remove own" on public.votes
  for delete to authenticated using (user_id = (select auth.uid()));

-- reports: any logged-in user can file one; only admins can read / dismiss.
drop policy if exists "reports: create own" on public.reports;
create policy "reports: create own" on public.reports
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "reports: admin reads" on public.reports;
create policy "reports: admin reads" on public.reports
  for select to authenticated using (public.is_admin());

drop policy if exists "reports: admin dismisses" on public.reports;
create policy "reports: admin dismisses" on public.reports
  for delete to authenticated using (public.is_admin());

-- ---------- 5. Photo storage ----------
-- Public bucket: anyone can view photos by URL.
-- Users upload only into a folder named after their own user id.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-photos', 'post-photos', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "post-photos: upload to own folder" on storage.objects;
create policy "post-photos: upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'post-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "post-photos: owner or admin reads metadata" on storage.objects;
create policy "post-photos: owner or admin reads metadata" on storage.objects
  for select to authenticated
  using (bucket_id = 'post-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));

drop policy if exists "post-photos: owner or admin deletes" on storage.objects;
create policy "post-photos: owner or admin deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));

-- ---------- 6. Make someone an admin (run by hand, after they signed up) ----------
-- update public.profiles set is_admin = true
-- where id = (select id from auth.users where email = 'admin@example.com');
