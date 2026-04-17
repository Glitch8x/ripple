require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const cloudinary = require('cloudinary').v2;
const express    = require('express');
const cors       = require('cors');
const morgan     = require('morgan');
const path       = require('path');
const bcrypt     = require('bcryptjs');
const multer     = require('multer');

const app  = express();
const PORT = process.env.PORT || 3000;

// ─── Supabase (service role — full DB access, bypasses RLS) ────────────────
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

// ─── Cloudinary ─────────────────────────────────────────────────────────────
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({ storage: multer.memoryStorage() });

async function uploadToCloudinary(buffer, folder = 'ripple') {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder }, (err, result) => {
      if (err) reject(err);
      else resolve(result.secure_url);
    });
    stream.end(buffer);
  });
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function extractHashtags(text) {
  const m = text.match(/#\w+/g);
  return m ? m.map(h => h.substring(1).toLowerCase()) : [];
}
function extractMentions(text) {
  const m = text.match(/@\w+/g);
  return m ? m.map(h => h.substring(1).toLowerCase()) : [];
}

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// ─── Public Config (sends anon key to frontend) ──────────────────────────────
app.get('/api/config', (req, res) => {
  res.json({
    supabaseUrl:     process.env.SUPABASE_URL,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY,
  });
});

// ─── JWT Auth Middleware ─────────────────────────────────────────────────────
// Verifies the Supabase JWT and attaches user info to req.user
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    // Validate the token with Supabase
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: 'Invalid token' });

    // Fetch the matching profile row
    let { data: profile } = await supabase
      .from('profiles')
      .select('id,username,handle,avatar,is_verified')
      .eq('id', user.id)
      .single();

    // Auto-repair missing profiles (e.g., Google OAuth if SQL trigger failed or omitted metadata)
    if (!profile) {
      const md = user.user_metadata || {};
      const baseName = md.full_name || md.name || md.username || (user.email ? user.email.split('@')[0] : 'user');
      const safeHandle = md.handle || (baseName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() + '_' + Math.floor(Math.random()*999));
      const fallbackAvatar = md.avatar_url || md.picture || 'https://i.pravatar.cc/150?u=default';

      const newProfile = {
        id: user.id,
        username: baseName,
        handle: safeHandle,
        avatar: fallbackAvatar
      };
      
      await supabase.from('profiles').insert(newProfile).select().single();
      profile = newProfile;
    } else if (user.user_metadata?.avatar_url && profile.avatar === 'https://i.pravatar.cc/150?u=default') {
      // Sync google avatar if it's currently using the default prawvatar
      const newAvatar = user.user_metadata.avatar_url || user.user_metadata.picture;
      if (newAvatar) {
         await supabase.from('profiles').update({ avatar: newAvatar }).eq('id', user.id);
         profile.avatar = newAvatar;
      }
    }

    req.user = profile || { id: user.id };
    next();
  } catch (err) {
    res.status(401).json({ error: 'Auth error' });
  }
}

// Optional auth — populates req.user if token present, but doesn't block
async function optionalAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '').trim();
  if (!token) return next();
  try {
    const { data: { user } } = await supabase.auth.getUser(token);
    if (user) {
      let { data: profile } = await supabase
        .from('profiles')
        .select('id,username,handle,avatar,is_verified')
        .eq('id', user.id)
        .single();
        
      if (!profile) {
        const md = user.user_metadata || {};
        const baseName = md.full_name || md.name || md.username || (user.email ? user.email.split('@')[0] : 'user');
        const safeHandle = md.handle || (baseName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() + '_' + Math.floor(Math.random()*999));
        const fallbackAvatar = md.avatar_url || md.picture || 'https://i.pravatar.cc/150?u=default';
  
        const newProfile = { id: user.id, username: baseName, handle: safeHandle, avatar: fallbackAvatar };
        await supabase.from('profiles').insert(newProfile).select().single();
        profile = newProfile;
      } else if (user.user_metadata?.avatar_url && profile.avatar === 'https://i.pravatar.cc/150?u=default') {
        const newAvatar = user.user_metadata.avatar_url || user.user_metadata.picture;
        if (newAvatar) {
           await supabase.from('profiles').update({ avatar: newAvatar }).eq('id', user.id);
           profile.avatar = newAvatar;
        }
      }
      req.user = profile || { id: user.id };
    }
  } catch (_) {}
  next();
}

// ══════════════════════════════════════════════════════════════════════════════
// WELCOME PACKAGE LOGIC
// ══════════════════════════════════════════════════════════════════════════════

async function sendWelcomePackage(userId) {
  try {
    // 1. Get IDs for Ripple Team and a few mock friends
    const { data: teamUsers } = await supabase
      .from('profiles')
      .select('id, handle')
      .in('handle', ['ripple', 'sarahw', 'devguru']);
    
    if (!teamUsers || teamUsers.length === 0) return;

    const team = teamUsers.find(u => u.handle === 'ripple')?.id;
    const sarah = teamUsers.find(u => u.handle === 'sarahw')?.id;
    const dev = teamUsers.find(u => u.handle === 'devguru')?.id;

    const welcomeMessages = [];
    if (team) {
      welcomeMessages.push({
        sender_id: team,
        receiver_id: userId,
        content: "Welcome to Ripple! 🌊 We're thrilled to have you here. Check out the Home feed to see what's happening!",
        created_at: new Date(Date.now() - 3600000).toISOString() // 1 hour ago
      });
    }

    if (sarah) {
      welcomeMessages.push({
        sender_id: sarah,
        receiver_id: userId,
        content: "Hey! Just saw you joined Ripple. Love the username! ✨ Let's catch up on the feed.",
        created_at: new Date(Date.now() - 1800000).toISOString() // 30 mins ago
      });
    }

    if (dev) {
      welcomeMessages.push({
        sender_id: dev,
        receiver_id: userId,
        content: "Welcome, developer! Ripple is all about fluid social connection. Build something cool! 💻",
        created_at: new Date(Date.now() - 900000).toISOString() // 15 mins ago
      });
    }

    if (welcomeMessages.length > 0) {
      await supabase.from('messages').insert(welcomeMessages);
    }
  } catch (err) {
    console.error('Failed to send welcome package:', err);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// AUTH ROUTES (Supabase handles login/signup on the frontend via JS SDK)
// These endpoints are just helpers/bridges
// ══════════════════════════════════════════════════════════════════════════════

// POST /api/auth/register — create auth user + profile via service role
app.post('/api/auth/register', async (req, res) => {
  const { username, handle, email, password } = req.body;
  if (!username || !handle || !email || !password)
    return res.status(400).json({ error: 'All fields are required' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const cleanHandle = handle.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();

  try {
    // Create the auth user
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email,
      password,
      user_metadata: { username, handle: cleanHandle },
      email_confirm: true, // skip email confirmation for MVP
    });

    if (authErr) {
      if (authErr.message.includes('already')) return res.status(409).json({ error: 'Email already registered' });
      return res.status(400).json({ error: authErr.message });
    }

    // Ensure profile exists (trigger should create it, but upsert to be safe)
    await supabase.from('profiles').upsert({
      id: authData.user.id,
      username,
      handle: cleanHandle,
    }, { onConflict: 'id' });

    // Sign in to get the session token
    const { data: session, error: signinErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signinErr) return res.status(500).json({ error: signinErr.message });

    const { data: profile } = await supabase
      .from('profiles')
      .select('id,username,handle,avatar,is_verified')
      .eq('id', authData.user.id)
      .single();

    // Trigger Welcome Package after successful signup
    await sendWelcomePackage(authData.user.id);

    res.status(201).json({ token: session.session.access_token, user: profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return res.status(401).json({ error: 'Invalid email or password' });

    const { data: profile } = await supabase
      .from('profiles')
      .select('id,username,handle,avatar,is_verified')
      .eq('id', data.user.id)
      .single();

    res.json({ token: data.session.access_token, user: profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/logout
app.post('/api/auth/logout', (req, res) => res.json({ success: true }));

// GET /api/auth/me
app.get('/api/auth/me', requireAuth, (req, res) => res.json(req.user));

// ══════════════════════════════════════════════════════════════════════════════
// USER ROUTES
// ══════════════════════════════════════════════════════════════════════════════

// PATCH /api/users/me — edit own profile
app.patch('/api/users/me', requireAuth,
  upload.fields([{ name: 'avatar', maxCount: 1 }, { name: 'banner', maxCount: 1 }]),
  async (req, res) => {
    const { username, bio, location, website } = req.body;
    let avatarUrl, bannerUrl;

    try {
      if (req.files?.avatar) avatarUrl = await uploadToCloudinary(req.files.avatar[0].buffer, 'ripple_profiles');
      if (req.files?.banner) bannerUrl = await uploadToCloudinary(req.files.banner[0].buffer, 'ripple_profiles');

      const updates = {};
      if (username)          updates.username = username;
      if (bio !== undefined) updates.bio = bio;
      if (location !== undefined) updates.location = location;
      if (website !== undefined)  updates.website  = website;
      if (avatarUrl)         updates.avatar  = avatarUrl;
      if (bannerUrl)         updates.banner  = bannerUrl;

      if (Object.keys(updates).length) {
        await supabase.from('profiles').update(updates).eq('id', req.user.id);
      }

      const { data: user } = await supabase
        .from('profiles')
        .select('id,username,handle,bio,avatar,banner,is_verified,followers_count,following_count,location,website')
        .eq('id', req.user.id)
        .single();

      res.json(user);
    } catch (err) { res.status(500).json({ error: err.message }); }
  }
);

// GET /api/users/:handle — public profile + their posts
app.get('/api/users/:handle', optionalAuth, async (req, res) => {
  const userId = req.user?.id ?? null;
  const limit  = Math.min(parseInt(req.query.limit)  || 10, 50);
  const offset = parseInt(req.query.offset) || 0;

  try {
    const { data: user, error } = await supabase
      .from('profiles')
      .select('id,username,handle,bio,avatar,banner,followers_count,following_count,is_verified,created_at,location,website')
      .eq('handle', req.params.handle)
      .single();

    if (error || !user) return res.status(404).json({ error: 'User not found' });

    let isFollowing = false;
    if (userId) {
      const { data: f } = await supabase.from('follows')
        .select('follower_id').eq('follower_id', userId).eq('following_id', user.id).maybeSingle();
      isFollowing = !!f;
    }

    // Fetch user posts with like/repost/bookmark status
    const { data: posts } = await supabase
      .from('posts')
      .select(`id, content, image_url, parent_id, likes_count, comments_count, reposts_count, is_featured, created_at,
               profiles!posts_user_id_fkey(username, handle, avatar, is_verified)`)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const enriched = await enrichPostsWithUserStatus(posts || [], userId);

    // Flatten joined profile fields
    const flatPosts = enriched.map(p => ({
      ...p,
      username:    p.profiles?.username,
      handle:      p.profiles?.handle,
      avatar:      p.profiles?.avatar,
      is_verified: p.profiles?.is_verified,
      timestamp:   p.created_at,
      profiles: undefined,
    }));

    res.json({ ...user, posts: flatPosts, isFollowing, joinedDate: user.created_at });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/users/:id/follow — toggle follow
app.post('/api/users/:id/follow', requireAuth, async (req, res) => {
  const follower_id  = req.user.id;
  const following_id = req.params.id;
  if (follower_id === following_id) return res.status(400).json({ error: 'Cannot follow yourself' });

  try {
    const { data: existing } = await supabase.from('follows')
      .select('follower_id').eq('follower_id', follower_id).eq('following_id', following_id).maybeSingle();

    if (existing) {
      await supabase.from('follows').delete().eq('follower_id', follower_id).eq('following_id', following_id);
      await supabase.from('profiles').update({ following_count: supabase.rpc('decrement', {}) }).eq('id', follower_id);
      // Use raw decrement via rpc or direct fetch-and-update
      await decrementCount('profiles', 'following_count', follower_id);
      await decrementCount('profiles', 'followers_count', following_id);
      res.json({ followed: false });
    } else {
      await supabase.from('follows').insert({ follower_id, following_id });
      await incrementCount('profiles', 'following_count', follower_id);
      await incrementCount('profiles', 'followers_count', following_id);
      // Notify
      await supabase.from('notifications').insert({ user_id: following_id, actor_id: follower_id, type: 'follow' });
      res.json({ followed: true });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/suggestions — who to follow
app.get('/api/suggestions', optionalAuth, async (req, res) => {
  const userId = req.user?.id ?? null;
  try {
    let query = supabase.from('profiles')
      .select('id,username,handle,bio,avatar,is_verified')
      .order('followers_count', { ascending: false })
      .limit(5);

    if (userId) {
      // Exclude self
      query = query.neq('id', userId);
    }

    const { data: users } = await query;
    res.json(users || []);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PATCH /api/users/me — update own profile
app.patch('/api/users/me', requireAuth, upload.fields([{ name: 'avatar', maxCount: 1 }, { name: 'banner', maxCount: 1 }]), async (req, res) => {
  const userId = req.user.id;
  const { username, bio, location, website } = req.body;
  const updates = {};

  if (username !== undefined) updates.username = username;
  if (bio !== undefined)      updates.bio      = bio;
  if (location !== undefined) updates.location = location;
  if (website !== undefined)  updates.website  = website;

  try {
    if (req.files) {
      if (req.files.avatar) updates.avatar = await uploadToCloudinary(req.files.avatar[0].buffer, 'avatars');
      if (req.files.banner) updates.banner = await uploadToCloudinary(req.files.banner[0].buffer, 'banners');
    }

    const { data: profile, error } = await supabase.from('profiles')
      .update(updates)
      .eq('id', userId)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.json(profile);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// FEED / POSTS ROUTES
// ══════════════════════════════════════════════════════════════════════════════

// Shared helper: enrich posts with user_liked, user_rippled, user_bookmarked
async function enrichPostsWithUserStatus(posts, userId) {
  if (!userId || !posts.length) return posts.map(p => ({ ...p, user_liked: false, user_rippled: false, user_bookmarked: false }));

  const ids = posts.map(p => p.id);

  const [{ data: likedRows }, { data: repostRows }, { data: bookmarkRows }] = await Promise.all([
    supabase.from('likes').select('post_id').eq('user_id', userId).in('post_id', ids),
    supabase.from('reposts').select('post_id').eq('user_id', userId).in('post_id', ids),
    supabase.from('bookmarks').select('post_id').eq('user_id', userId).in('post_id', ids),
  ]);

  const likedSet    = new Set((likedRows    || []).map(r => r.post_id));
  const repostSet   = new Set((repostRows   || []).map(r => r.post_id));
  const bookmarkSet = new Set((bookmarkRows || []).map(r => r.post_id));

  return posts.map(p => ({
    ...p,
    user_liked:      likedSet.has(p.id),
    user_rippled:    repostSet.has(p.id),
    user_bookmarked: bookmarkSet.has(p.id),
  }));
}

function flattenPost(p) {
  return {
    ...p,
    username:    p.profiles?.username,
    handle:      p.profiles?.handle,
    avatar:      p.profiles?.avatar,
    is_verified: p.profiles?.is_verified,
    timestamp:   p.created_at,
    profiles: undefined,
  };
}

const POST_SELECT = `id, content, image_url, parent_id, likes_count, comments_count, reposts_count, is_featured, created_at,
  profiles!posts_user_id_fkey(username, handle, avatar, is_verified)`;

// GET /api/posts — home feed & filtering
app.get('/api/posts', optionalAuth, async (req, res) => {
  const { filter, q } = req.query;
  const userId = req.user?.id ?? null;
  const limit  = Math.min(parseInt(req.query.limit)  || 10, 50);
  const offset = parseInt(req.query.offset) || 0;

  try {
    let posts;

    if (filter === 'bookmarks' && userId) {
      const { data: bm } = await supabase
        .from('bookmarks')
        .select(`post_id, posts!inner(${POST_SELECT})`)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      posts = (bm || []).map(b => b.posts);

    } else if (filter === 'following' && userId) {
      // Get following IDs
      const { data: follows } = await supabase.from('follows').select('following_id').eq('follower_id', userId);
      const followingIds = (follows || []).map(f => f.following_id);
      followingIds.push(userId);

      const { data } = await supabase
        .from('posts')
        .select(POST_SELECT)
        .in('user_id', followingIds)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      posts = data || [];

    } else if (q) {
      const { data } = await supabase
        .from('posts')
        .select(POST_SELECT)
        .ilike('content', `%${q}%`)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      posts = data || [];

    } else {
      const { data } = await supabase
        .from('posts')
        .select(POST_SELECT)
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      posts = data || [];
    }

    const enriched = await enrichPostsWithUserStatus(posts, userId);
    res.json(enriched.map(flattenPost));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/posts — create ripple
app.post('/api/posts', requireAuth, upload.single('image'), async (req, res) => {
  const { content, parent_id } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });
  if (content.length > 280) return res.status(400).json({ error: 'Content exceeds 280 characters' });

  try {
    let image_url = null;
    if (req.file) image_url = await uploadToCloudinary(req.file.buffer, 'ripple');

    const { data: post, error } = await supabase.from('posts').insert({
      user_id:   req.user.id,
      content:   content.trim(),
      image_url,
      parent_id: parent_id ? parseInt(parent_id) : null,
    }).select(`${POST_SELECT}`).single();

    if (error) return res.status(500).json({ error: error.message });

    // Hashtags
    const tags = extractHashtags(content);
    for (const tag of tags) {
      const { data: ht } = await supabase.from('hashtags')
        .upsert({ tag, count: 1 }, { onConflict: 'tag', ignoreDuplicates: false })
        .select('id').single();
      if (ht) await supabase.from('post_hashtags').upsert({ post_id: post.id, hashtag_id: ht.id }, { ignoreDuplicates: true });
      // Increment count
      await supabase.rpc('increment_hashtag', { tag_name: tag }).catch(() => {});
    }

    // Mentions → notifications
    const mentions = extractMentions(content);
    for (const handle of mentions) {
      const { data: mentioned } = await supabase.from('profiles').select('id').eq('handle', handle).maybeSingle();
      if (mentioned && mentioned.id !== req.user.id) {
        await supabase.from('notifications').insert({ user_id: mentioned.id, actor_id: req.user.id, type: 'mention', post_id: post.id });
      }
    }

    res.status(201).json(flattenPost({ ...post, user_liked: false, user_rippled: false, user_bookmarked: false }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/posts/:id — single post + replies
app.get('/api/posts/:id', optionalAuth, async (req, res) => {
  const userId = req.user?.id ?? null;
  try {
    const { data: post } = await supabase
      .from('posts')
      .select(POST_SELECT)
      .eq('id', req.params.id)
      .single();

    if (!post) return res.status(404).json({ error: 'Post not found' });

    const { data: comments } = await supabase
      .from('comments')
      .select(`id, content, parent_id, likes_count, created_at, profiles!comments_user_id_fkey(username, handle, avatar, is_verified)`)
      .eq('post_id', req.params.id)
      .order('created_at', { ascending: true });

    const flatComments = (comments || []).map(c => ({
      ...c,
      username:    c.profiles?.username,
      handle:      c.profiles?.handle,
      avatar:      c.profiles?.avatar,
      is_verified: c.profiles?.is_verified,
      timestamp:   c.created_at,
      profiles: undefined,
    }));

    res.json({ post: flattenPost(post), comments: flatComments });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/posts/:id
app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  try {
    const { data: post } = await supabase.from('posts').select('user_id').eq('id', req.params.id).single();
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    await supabase.from('posts').delete().eq('id', req.params.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/posts/:id/like — toggle like
app.post('/api/posts/:id/like', requireAuth, async (req, res) => {
  const user_id = req.user.id;
  const post_id = parseInt(req.params.id);
  try {
    const { data: existing } = await supabase.from('likes')
      .select('user_id').eq('user_id', user_id).eq('post_id', post_id).maybeSingle();

    if (existing) {
      await supabase.from('likes').delete().eq('user_id', user_id).eq('post_id', post_id);
      await decrementCount('posts', 'likes_count', post_id, 'id');
      res.json({ liked: false });
    } else {
      await supabase.from('likes').insert({ user_id, post_id });
      await incrementCount('posts', 'likes_count', post_id, 'id');
      // Notify post owner
      const { data: post } = await supabase.from('posts').select('user_id').eq('id', post_id).single();
      if (post && post.user_id !== user_id) {
        await supabase.from('notifications').insert({ user_id: post.user_id, actor_id: user_id, type: 'like', post_id });
      }
      res.json({ liked: true });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/posts/:id/ripple — toggle repost
app.post('/api/posts/:id/ripple', requireAuth, async (req, res) => {
  const user_id = req.user.id;
  const post_id = parseInt(req.params.id);
  try {
    const { data: existing } = await supabase.from('reposts')
      .select('user_id').eq('user_id', user_id).eq('post_id', post_id).maybeSingle();

    if (existing) {
      await supabase.from('reposts').delete().eq('user_id', user_id).eq('post_id', post_id);
      await decrementCount('posts', 'reposts_count', post_id, 'id');
      res.json({ rippled: false });
    } else {
      await supabase.from('reposts').insert({ user_id, post_id });
      await incrementCount('posts', 'reposts_count', post_id, 'id');
      const { data: post } = await supabase.from('posts').select('user_id').eq('id', post_id).single();
      if (post && post.user_id !== user_id) {
        await supabase.from('notifications').insert({ user_id: post.user_id, actor_id: user_id, type: 'ripple', post_id });
      }
      res.json({ rippled: true });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/posts/:id/bookmark — toggle bookmark
app.post('/api/posts/:id/bookmark', requireAuth, async (req, res) => {
  const user_id = req.user.id;
  const post_id = parseInt(req.params.id);
  try {
    const { data: existing } = await supabase.from('bookmarks')
      .select('user_id').eq('user_id', user_id).eq('post_id', post_id).maybeSingle();

    if (existing) {
      await supabase.from('bookmarks').delete().eq('user_id', user_id).eq('post_id', post_id);
      res.json({ bookmarked: false });
    } else {
      await supabase.from('bookmarks').insert({ user_id, post_id });
      res.json({ bookmarked: true });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/posts/:id/comment — add comment
app.post('/api/posts/:id/comment', requireAuth, async (req, res) => {
  const user_id = req.user.id;
  const post_id = parseInt(req.params.id);
  const { content, parent_id } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Content required' });

  try {
    const { data: comment, error } = await supabase.from('comments').insert({
      post_id, user_id, content: content.trim(),
      parent_id: parent_id ? parseInt(parent_id) : null,
    }).select('id').single();

    if (error) return res.status(500).json({ error: error.message });

    await incrementCount('posts', 'comments_count', post_id, 'id');

    const { data: post } = await supabase.from('posts').select('user_id').eq('id', post_id).single();
    if (post && post.user_id !== user_id) {
      await supabase.from('notifications').insert({ user_id: post.user_id, actor_id: user_id, type: 'comment', post_id });
    }

    // Mentions in comment
    const mentions = extractMentions(content);
    for (const handle of mentions) {
      const { data: m } = await supabase.from('profiles').select('id').eq('handle', handle).maybeSingle();
      if (m && m.id !== user_id) {
        await supabase.from('notifications').insert({ user_id: m.id, actor_id: user_id, type: 'mention', post_id });
      }
    }

    res.status(201).json({ id: comment.id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// EXPLORE / TRENDING / SEARCH
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/explore', async (req, res) => {
  try {
    const { data: featured } = await supabase
      .from('posts')
      .select(POST_SELECT)
      .eq('is_featured', true)
      .order('likes_count', { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: popular } = await supabase
      .from('posts')
      .select(POST_SELECT)
      .order('likes_count', { ascending: false })
      .limit(12);

    const flat = (arr) => (arr || []).map(flattenPost);
    res.json({ featured: featured ? flattenPost(featured) : flat(popular)[0], popular: flat(popular) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/trending', async (req, res) => {
  try {
    const { data: trending } = await supabase
      .from('hashtags')
      .select('tag,count')
      .order('count', { ascending: false })
      .limit(8);

    res.json((trending || []).map(t => ({
      category: 'Trending', tag: '#' + t.tag, count: t.count.toLocaleString() + ' Ripples'
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/search', optionalAuth, async (req, res) => {
  const q    = (req.query.q || '').trim();
  const type = req.query.type || 'all';
  const limit  = Math.min(parseInt(req.query.limit) || 10, 50);
  const offset = parseInt(req.query.offset) || 0;
  const userId = req.user?.id ?? null;

  if (!q) return res.json({ users: [], posts: [] });

  try {
    let users = [], posts = [];

    if (type === 'all' || type === 'people') {
      const { data } = await supabase.from('profiles')
        .select('id,username,handle,bio,avatar,is_verified')
        .or(`username.ilike.%${q}%,handle.ilike.%${q}%,bio.ilike.%${q}%`)
        .range(offset, offset + limit - 1);
      users = data || [];
    }

    if (type === 'all' || type === 'posts') {
      const { data } = await supabase.from('posts')
        .select(POST_SELECT)
        .ilike('content', `%${q}%`)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      const enriched = await enrichPostsWithUserStatus(data || [], userId);
      posts = enriched.map(flattenPost);
    }

    if (type === 'tags') {
      const tag = q.startsWith('#') ? q.substring(1).toLowerCase() : q.toLowerCase();
      const { data: hashData } = await supabase.from('hashtags')
        .select('id').ilike('tag', `%${tag}%`).limit(10);
      if (hashData?.length) {
        const hIds = hashData.map(h => h.id);
        const { data: phData } = await supabase.from('post_hashtags')
          .select('post_id').in('hashtag_id', hIds);
        const pIds = [...new Set((phData || []).map(p => p.post_id))];
        if (pIds.length) {
          const { data } = await supabase.from('posts')
            .select(POST_SELECT).in('id', pIds)
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);
          const enriched = await enrichPostsWithUserStatus(data || [], userId);
          posts = enriched.map(flattenPost);
        }
      }
    }

    res.json({ users, posts });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// NOTIFICATIONS
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/notifications', requireAuth, async (req, res) => {
  const userId = req.user.id;
  try {
    const { data: rows } = await supabase
      .from('notifications')
      .select(`id, type, post_id, is_read, created_at,
               profiles!notifications_actor_id_fkey(username, handle, avatar)`)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    // Mark all as read
    await supabase.from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);

    const flat = (rows || []).map(n => ({
      ...n,
      username:  n.profiles?.username,
      handle:    n.profiles?.handle,
      avatar:    n.profiles?.avatar,
      timestamp: n.created_at,
      profiles:  undefined,
    }));
    res.json(flat);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/notifications/count', requireAuth, async (req, res) => {
  try {
    const { count } = await supabase.from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', req.user.id).eq('is_read', false);
    res.json({ count: count || 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// MESSAGES (DMs)
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/messages/conversations', requireAuth, async (req, res) => {
  const userId = req.user.id;
  try {
    // Get all conversations where user is sender or receiver
    const { data: msgs } = await supabase.from('messages')
      .select('sender_id, receiver_id')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    // Extract unique other user IDs
    const otherIds = [...new Set((msgs || []).map(m =>
      m.sender_id === userId ? m.receiver_id : m.sender_id
    ))];

    if (!otherIds.length) return res.json([]);

    // Fetch their profiles + last message
    const convos = await Promise.all(otherIds.map(async otherId => {
      const { data: profile } = await supabase.from('profiles')
        .select('id,username,handle,avatar').eq('id', otherId).single();
      const { data: last } = await supabase.from('messages')
        .select('content,created_at')
        .or(`and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();
      return { ...profile, last_message: last?.content, last_time: last?.created_at };
    }));

    res.json(convos.sort((a,b) => new Date(b.last_time) - new Date(a.last_time)));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/messages/:otherId', requireAuth, async (req, res) => {
  const userId  = req.user.id;
  const otherId = req.params.otherId;
  try {
    const { data: messages } = await supabase.from('messages')
      .select('*')
      .or(`and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`)
      .order('created_at', { ascending: true });

    // Mark received messages as read
    await supabase.from('messages').update({ is_read: true })
      .eq('sender_id', otherId).eq('receiver_id', userId).eq('is_read', false);

    res.json((messages || []).map(m => ({ ...m, timestamp: m.created_at })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/messages', requireAuth, async (req, res) => {
  const sender_id = req.user.id;
  const { receiver_id, content } = req.body;
  if (!receiver_id || !content?.trim()) return res.status(400).json({ error: 'receiver_id and content required' });

  try {
    const { data: msg, error } = await supabase.from('messages').insert({
      sender_id, receiver_id, content: content.trim()
    }).select().single();

    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ ...msg, timestamp: msg.created_at });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════════════════════════════════════════════════
// UTILITY HELPERS
// ══════════════════════════════════════════════════════════════════════════════

async function incrementCount(table, column, id, idColumn = 'id') {
  const { data: current } = await supabase.from(table).select(column).eq(idColumn, id).single();
  if (current) {
    await supabase.from(table).update({ [column]: (current[column] || 0) + 1 }).eq(idColumn, id);
  }
}

async function decrementCount(table, column, id, idColumn = 'id') {
  const { data: current } = await supabase.from(table).select(column).eq(idColumn, id).single();
  if (current) {
    await supabase.from(table).update({ [column]: Math.max(0, (current[column] || 0) - 1) }).eq(idColumn, id);
  }
}

// ─── Start ────────────────────────────────────────────────────────────────────
// Only start the listener if we're not running as a Vercel serverless function
if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
  app.listen(PORT, () => console.log(`\n🌊 Ripple [Supabase] → http://localhost:${PORT}\n`));
}

// Export for Vercel
module.exports = app;
