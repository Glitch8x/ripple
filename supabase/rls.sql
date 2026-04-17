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
