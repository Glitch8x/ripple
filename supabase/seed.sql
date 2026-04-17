-- ============================================================
-- RIPPLE — Demo Seed Data
-- Run AFTER schema.sql and rls.sql
-- NOTE: These UUIDs are fixed so references stay consistent.
-- ============================================================

-- Seed demo profiles directly (bypassing auth — for testing only)
insert into public.profiles (id, username, handle, bio, avatar, is_verified, followers_count, following_count)
values
  ('00000000-0000-0000-0000-000000000001', 'Ripple Team',  'ripple',    'Official Ripple account 🌊',               'https://i.pravatar.cc/150?u=ripple',  true,  4, 2),
  ('00000000-0000-0000-0000-000000000002', 'Jane Doe',     'janedoe',   'Adventurer & UI Designer ✨',              'https://i.pravatar.cc/150?u=jane',    false, 1, 1),
  ('00000000-0000-0000-0000-000000000003', 'Sarah Wilson', 'sarahw',    'Coffee lover & photographer ☕',           'https://i.pravatar.cc/150?u=sarah',   true,  1, 0),
  ('00000000-0000-0000-0000-000000000004', 'Dev Guru',     'devguru',   'Code is poetry. #webdev #blockchain',     'https://i.pravatar.cc/150?u=dev',     false, 1, 1),
  ('00000000-0000-0000-0000-000000000005', 'Crypto Kai',   'cryptokai', 'Sui & Solana builder. GM always 🚀',      'https://i.pravatar.cc/150?u=kai',     true,  1, 1)
on conflict (id) do nothing;

-- Posts
insert into public.posts (id, user_id, content, image_url, likes_count, comments_count, reposts_count, is_featured)
overriding system value
values
  (1, '00000000-0000-0000-0000-000000000001', 'Welcome to the future of social networking with Ripple! 🌊 #ripple #web3',          'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800', 124, 12, 34, true),
  (2, '00000000-0000-0000-0000-000000000002', 'Just joined Ripple. The glassmorphism UI is absolutely stunning ✨ #design',           null, 45, 3, 8, false),
  (3, '00000000-0000-0000-0000-000000000003', 'Check out this sunset from my trip! 🌅 #travel #photography',                         'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800', 89, 5, 15, false),
  (4, '00000000-0000-0000-0000-000000000004', 'The Sui blockchain is the fastest L1 I have ever deployed on. #sui #web3',            null, 67, 9, 21, false),
  (5, '00000000-0000-0000-0000-000000000005', 'GM Ripple fam! Building in public today 🔨 #buildinpublic #solana',                  null, 44, 7, 12, false),
  (6, '00000000-0000-0000-0000-000000000001', 'The timeline pull model is elegant for MVP. Redis fan-out is the next step 🚀 #engineering', null, 31, 4, 6, false),
  (7, '00000000-0000-0000-0000-000000000002', 'Design systems save so much time long-term. Always worth the upfront cost 📐 #ui #ux', null, 28, 2, 5, false)
on conflict (id) do nothing;

-- Reset post sequence
select setval('public.posts_id_seq', (select max(id) from public.posts));

-- Hashtags
insert into public.hashtags (tag, count)
values
  ('ripple', 5), ('web3', 8), ('design', 12), ('travel', 7), ('photography', 6),
  ('sui', 9), ('solana', 11), ('engineering', 4), ('buildinpublic', 15), ('blockchain', 10),
  ('ui', 6), ('ux', 5)
on conflict (tag) do update set count = excluded.count;

-- Post-Hashtag links
insert into public.post_hashtags (post_id, hashtag_id)
select p.id, h.id
from (values
  (1,'ripple'), (1,'web3'),
  (2,'design'),
  (3,'travel'), (3,'photography'),
  (4,'sui'), (4,'web3'),
  (5,'buildinpublic'), (5,'solana'),
  (6,'engineering'),
  (7,'ui'), (7,'ux')
) as pairs(pid, htag)
join public.posts p on p.id = pairs.pid
join public.hashtags h on h.tag = pairs.htag
on conflict do nothing;

-- Follows
insert into public.follows (follower_id, following_id)
values
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000005'),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000004')
on conflict do nothing;

-- Notifications
insert into public.notifications (user_id, actor_id, type, post_id)
values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'like',   1),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'follow', null),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'ripple', 1),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'follow', null)
on conflict do nothing;

-- Messages
insert into public.messages (sender_id, receiver_id, content)
values
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Hey! Love the Ripple app 🔥'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'Thanks Jane! Really glad you like it.'),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'When is the Web3 integration dropping?'),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001', 'GM! Are you building on Sui too?'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000005', 'Yes! Sui wallet verification is on the roadmap 🚀')
on conflict do nothing;
