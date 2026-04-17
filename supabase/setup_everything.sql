-- ============================================================
-- RIPPLE — Supabase Schema
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor)
-- ============================================================

-- ── Extensions ────────────────────────────────────────────────
create extension if not exists "uuid-ossp";

-- ── Profiles ──────────────────────────────────────────────────
-- Linked 1:1 to auth.users via trigger
create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  username       text not null,
  handle         text unique not null,
  bio            text default 'Catching ripples in the stream of modern tech.',
  avatar         text default 'https://i.pravatar.cc/150?u=default',
  banner         text default 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809',
  location       text default '',
  website        text default '',
  is_verified    boolean default false,
  followers_count integer default 0,
  following_count integer default 0,
  created_at     timestamptz default now()
);

-- Auto-create a profile row when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, username, handle)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'handle', split_part(new.email, '@', 1) || '_' || floor(random()*9999)::text)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ── Posts ─────────────────────────────────────────────────────
create table if not exists public.posts (
  id             bigserial primary key,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  content        text not null check (char_length(content) <= 280),
  image_url      text,
  parent_id      bigint references public.posts(id) on delete cascade,
  likes_count    integer default 0,
  comments_count integer default 0,
  reposts_count  integer default 0,
  is_featured    boolean default false,
  created_at     timestamptz default now()
);

-- ── Likes ─────────────────────────────────────────────────────
create table if not exists public.likes (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  post_id   bigint not null references public.posts(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, post_id)
);

-- ── Reposts ───────────────────────────────────────────────────
create table if not exists public.reposts (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  post_id   bigint not null references public.posts(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, post_id)
);

-- ── Bookmarks ─────────────────────────────────────────────────
create table if not exists public.bookmarks (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  post_id   bigint not null references public.posts(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, post_id)
);

-- ── Follows ───────────────────────────────────────────────────
create table if not exists public.follows (
  follower_id  uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

-- ── Comments ──────────────────────────────────────────────────
create table if not exists public.comments (
  id          bigserial primary key,
  post_id     bigint not null references public.posts(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  parent_id   bigint references public.comments(id) on delete cascade,
  content     text not null check (char_length(content) <= 280),
  likes_count integer default 0,
  created_at  timestamptz default now()
);

-- ── Hashtags ──────────────────────────────────────────────────
create table if not exists public.hashtags (
  id           bigserial primary key,
  tag          text unique not null,
  count        integer default 1,
  last_updated timestamptz default now()
);

create table if not exists public.post_hashtags (
  post_id    bigint not null references public.posts(id) on delete cascade,
  hashtag_id bigint not null references public.hashtags(id) on delete cascade,
  primary key (post_id, hashtag_id)
);

-- ── Notifications ─────────────────────────────────────────────
-- type: 'like' | 'follow' | 'comment' | 'ripple' | 'mention'
create table if not exists public.notifications (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  actor_id   uuid not null references public.profiles(id) on delete cascade,
  type       text not null,
  post_id    bigint references public.posts(id) on delete set null,
  is_read    boolean default false,
  created_at timestamptz default now()
);

-- ── Messages ──────────────────────────────────────────────────
create table if not exists public.messages (
  id          bigserial primary key,
  sender_id   uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content     text not null,
  is_read     boolean default false,
  created_at  timestamptz default now()
);

-- ── Indexes ───────────────────────────────────────────────────
create index if not exists idx_posts_user_id     on public.posts(user_id);
create index if not exists idx_posts_created_at  on public.posts(created_at desc);
create index if not exists idx_posts_parent_id   on public.posts(parent_id);
create index if not exists idx_follows_follower  on public.follows(follower_id);
create index if not exists idx_follows_following on public.follows(following_id);
create index if not exists idx_likes_post        on public.likes(post_id);
create index if not exists idx_reposts_post      on public.reposts(post_id);
create index if not exists idx_bookmarks_user    on public.bookmarks(user_id);
create index if not exists idx_notif_user        on public.notifications(user_id, is_read);
create index if not exists idx_messages_pair     on public.messages(sender_id, receiver_id);
create index if not exists idx_messages_receiver on public.messages(receiver_id, created_at desc);
-- ============================================================
-- RIPPLE — Row Level Security (RLS) Policies
-- Run AFTER schema.sql in the Supabase SQL Editor
-- ============================================================

-- Enable RLS on all tables
alter table public.profiles         enable row level security;
alter table public.posts             enable row level security;
alter table public.likes             enable row level security;
alter table public.reposts           enable row level security;
alter table public.bookmarks         enable row level security;
alter table public.follows           enable row level security;
alter table public.comments          enable row level security;
alter table public.hashtags          enable row level security;
alter table public.post_hashtags     enable row level security;
alter table public.notifications     enable row level security;
alter table public.messages          enable row level security;

-- ── Profiles ──────────────────────────────────────────────────
-- Anyone can read profiles (public social app)
create policy "profiles: public read"
  on public.profiles for select using (true);

-- Users can only update their own profile
create policy "profiles: owner update"
  on public.profiles for update
  using (auth.uid() = id);

-- Service role can insert (trigger creates profile)
create policy "profiles: service insert"
  on public.profiles for insert
  with check (true);

-- ── Posts ─────────────────────────────────────────────────────
create policy "posts: public read"
  on public.posts for select using (true);

create policy "posts: authenticated insert"
  on public.posts for insert
  with check (auth.uid() = user_id);

create policy "posts: owner update"
  on public.posts for update
  using (auth.uid() = user_id);

create policy "posts: owner delete"
  on public.posts for delete
  using (auth.uid() = user_id);

-- ── Likes ─────────────────────────────────────────────────────
create policy "likes: public read"
  on public.likes for select using (true);

create policy "likes: authenticated insert"
  on public.likes for insert
  with check (auth.uid() = user_id);

create policy "likes: owner delete"
  on public.likes for delete
  using (auth.uid() = user_id);

-- ── Reposts ───────────────────────────────────────────────────
create policy "reposts: public read"
  on public.reposts for select using (true);

create policy "reposts: authenticated insert"
  on public.reposts for insert
  with check (auth.uid() = user_id);

create policy "reposts: owner delete"
  on public.reposts for delete
  using (auth.uid() = user_id);

-- ── Bookmarks ─────────────────────────────────────────────────
create policy "bookmarks: owner read"
  on public.bookmarks for select
  using (auth.uid() = user_id);

create policy "bookmarks: owner insert"
  on public.bookmarks for insert
  with check (auth.uid() = user_id);

create policy "bookmarks: owner delete"
  on public.bookmarks for delete
  using (auth.uid() = user_id);

-- ── Follows ───────────────────────────────────────────────────
create policy "follows: public read"
  on public.follows for select using (true);

create policy "follows: authenticated insert"
  on public.follows for insert
  with check (auth.uid() = follower_id);

create policy "follows: owner delete"
  on public.follows for delete
  using (auth.uid() = follower_id);

-- ── Comments ──────────────────────────────────────────────────
create policy "comments: public read"
  on public.comments for select using (true);

create policy "comments: authenticated insert"
  on public.comments for insert
  with check (auth.uid() = user_id);

create policy "comments: owner delete"
  on public.comments for delete
  using (auth.uid() = user_id);

-- ── Hashtags ──────────────────────────────────────────────────
create policy "hashtags: public read"
  on public.hashtags for select using (true);

create policy "hashtags: authenticated insert"
  on public.hashtags for insert with check (true);

create policy "hashtags: authenticated update"
  on public.hashtags for update using (true);

create policy "post_hashtags: public read"
  on public.post_hashtags for select using (true);

create policy "post_hashtags: authenticated insert"
  on public.post_hashtags for insert with check (true);

-- ── Notifications ─────────────────────────────────────────────
create policy "notifications: owner read"
  on public.notifications for select
  using (auth.uid() = user_id);

create policy "notifications: authenticated insert"
  on public.notifications for insert
  with check (true);

create policy "notifications: owner update"
  on public.notifications for update
  using (auth.uid() = user_id);

-- ── Messages ──────────────────────────────────────────────────
create policy "messages: participant read"
  on public.messages for select
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

create policy "messages: authenticated sender insert"
  on public.messages for insert
  with check (auth.uid() = sender_id);

create policy "messages: receiver update (mark read)"
  on public.messages for update
  using (auth.uid() = receiver_id);
