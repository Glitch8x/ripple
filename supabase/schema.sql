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
