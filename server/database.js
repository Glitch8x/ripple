const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const db = new Database(path.join(__dirname, 'ripple.db'));

// Enable WAL mode for better concurrency + performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ──────────────────────────────────────────────
// SCHEMA — single source of truth
// ──────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    username         TEXT    NOT NULL,
    handle           TEXT    UNIQUE NOT NULL,
    email            TEXT    UNIQUE NOT NULL,
    password         TEXT,
    google_id        TEXT    UNIQUE,
    bio              TEXT,
    avatar           TEXT    DEFAULT 'https://i.pravatar.cc/150?u=default',
    banner           TEXT    DEFAULT 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809',
    is_verified      INTEGER DEFAULT 0,
    followers_count  INTEGER DEFAULT 0,
    following_count  INTEGER DEFAULT 0,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS posts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL,
    content        TEXT    NOT NULL CHECK(length(content) <= 280),
    image_url      TEXT,
    parent_id      INTEGER,                    -- for reply-threads
    likes_count    INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    reposts_count  INTEGER DEFAULT 0,
    is_featured    INTEGER DEFAULT 0,
    timestamp      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id)   REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (parent_id) REFERENCES posts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     INTEGER NOT NULL,
    user_id     INTEGER NOT NULL,
    parent_id   INTEGER,
    content     TEXT    NOT NULL,
    likes_count INTEGER DEFAULT 0,
    timestamp   DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id)   REFERENCES posts(id)    ON DELETE CASCADE,
    FOREIGN KEY (user_id)   REFERENCES users(id)    ON DELETE CASCADE,
    FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS hashtags (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    tag          TEXT    UNIQUE NOT NULL,
    count        INTEGER DEFAULT 1,
    last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS post_hashtags (
    post_id    INTEGER NOT NULL,
    hashtag_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, hashtag_id),
    FOREIGN KEY (post_id)    REFERENCES posts(id)    ON DELETE CASCADE,
    FOREIGN KEY (hashtag_id) REFERENCES hashtags(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS likes (
    user_id   INTEGER NOT NULL,
    post_id   INTEGER NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, post_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS follows (
    follower_id  INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    timestamp    DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, following_id),
    FOREIGN KEY (follower_id)  REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reposts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL,
    original_post_id INTEGER NOT NULL,
    timestamp        DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, original_post_id),
    FOREIGN KEY (user_id)          REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (original_post_id) REFERENCES posts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bookmarks (
    user_id   INTEGER NOT NULL,
    post_id   INTEGER NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, post_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id   INTEGER NOT NULL,
    actor_id  INTEGER NOT NULL,
    type      TEXT    NOT NULL,  -- 'like' | 'follow' | 'comment' | 'ripple' | 'mention'
    post_id   INTEGER,
    is_read   INTEGER DEFAULT 0,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id)  REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id   INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    content     TEXT    NOT NULL,
    is_read     INTEGER DEFAULT 0,
    timestamp   DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sender_id)   REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// ──────────────────────────────────────────────
// INDEXES — for query performance
// ──────────────────────────────────────────────
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_posts_user_id   ON posts(user_id);
  CREATE INDEX IF NOT EXISTS idx_posts_timestamp  ON posts(timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
  CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
  CREATE INDEX IF NOT EXISTS idx_likes_post       ON likes(post_id);
  CREATE INDEX IF NOT EXISTS idx_notif_user       ON notifications(user_id, is_read);
  CREATE INDEX IF NOT EXISTS idx_messages_pair    ON messages(sender_id, receiver_id);
`);

// ──────────────────────────────────────────────
// SEED — only when the database is empty
// ──────────────────────────────────────────────
const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
if (userCount === 0) {
  console.log('[DB] Seeding initial data...');
  const pw = bcrypt.hashSync('password123', 10);

  const insertUser = db.prepare(
    'INSERT INTO users (username, handle, email, password, bio, avatar, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertUser.run('Ripple Team',    'ripple',   'team@ripple.com',  pw, 'Official Ripple account 🌊',             'https://i.pravatar.cc/150?u=ripple',  1);
  insertUser.run('Jane Doe',       'janedoe',  'jane@example.com', pw, 'Adventurer & UI Designer ✨',            'https://i.pravatar.cc/150?u=jane',    0);
  insertUser.run('Sarah Wilson',   'sarahw',   'sarah@example.com',pw, 'Coffee lover & photographer ☕',         'https://i.pravatar.cc/150?u=sarah',   1);
  insertUser.run('Dev Guru',       'devguru',  'dev@example.com',  pw, 'Code is poetry. #webdev #blockchain',   'https://i.pravatar.cc/150?u=dev',     0);
  insertUser.run('Crypto Kai',     'cryptokai','kai@example.com',  pw, 'Sui & Solana builder. GM always 🚀',    'https://i.pravatar.cc/150?u=kai',     1);

  const insertPost = db.prepare(
    'INSERT INTO posts (user_id, content, image_url, likes_count, comments_count, reposts_count, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertPost.run(1, 'Welcome to the future of social networking with Ripple! 🌊 #ripple #web3',   'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800', 124, 12, 34, 1);
  insertPost.run(2, 'Just joined Ripple. The glassmorphism UI is absolutely stunning ✨ #design',   null, 45, 3, 8, 0);
  insertPost.run(3, 'Check out this sunset from my trip! 🌅 #travel #photography',                'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800', 89, 5, 15, 0);
  insertPost.run(4, 'The Sui blockchain is the fastest L1 I have ever deployed on. #sui #web3',    null, 67, 9, 21, 0);
  insertPost.run(5, 'GM Ripple fam! Building in public today 🔨 #buildinpublic #solana',           null, 44, 7, 12, 0);
  insertPost.run(1, 'The timeline pull model is elegant for MVP. Redis fan-out is the next step 🚀 #engineering', null, 31, 4, 6, 0);
  insertPost.run(2, 'Design systems save so much time long-term. Always worth the upfront cost 📐 #ui #ux', null, 28, 2, 5, 0);

  // Seed hashtags
  const insertTag = db.prepare(
    'INSERT INTO hashtags (tag, count) VALUES (?, ?) ON CONFLICT(tag) DO UPDATE SET count = count + excluded.count'
  );
  insertTag.run('ripple', 5);
  insertTag.run('web3', 8);
  insertTag.run('design', 12);
  insertTag.run('travel', 7);
  insertTag.run('photography', 6);
  insertTag.run('sui', 9);
  insertTag.run('solana', 11);
  insertTag.run('engineering', 4);
  insertTag.run('buildinpublic', 15);
  insertTag.run('blockchain', 10);

  // Seed some follows
  const follow = db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)');
  follow.run(2, 1); follow.run(3, 1); follow.run(4, 1); follow.run(5, 1);
  follow.run(1, 2); follow.run(1, 3);
  follow.run(4, 5); follow.run(5, 4);

  // Update follower/following counts
  db.prepare('UPDATE users SET followers_count = 4, following_count = 2 WHERE id = 1').run();
  db.prepare('UPDATE users SET followers_count = 1, following_count = 1 WHERE id = 2').run();
  db.prepare('UPDATE users SET followers_count = 1, following_count = 0 WHERE id = 3').run();
  db.prepare('UPDATE users SET followers_count = 1, following_count = 1 WHERE id = 4').run();
  db.prepare('UPDATE users SET followers_count = 1, following_count = 1 WHERE id = 5').run();

  // Seed notifications
  const notif = db.prepare('INSERT INTO notifications (user_id, actor_id, type, post_id) VALUES (?, ?, ?, ?)');
  notif.run(1, 2, 'like',   1);
  notif.run(1, 3, 'follow', null);
  notif.run(1, 4, 'ripple', 1);
  notif.run(2, 1, 'follow', null);

  // Seed messages
  const msg = db.prepare('INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)');
  msg.run(2, 1, 'Hey! Love the Ripple app 🔥');
  msg.run(1, 2, 'Thanks Jane! Really glad you like it.');
  msg.run(2, 1, 'When is the Web3 integration dropping?');
  msg.run(5, 1, 'GM! Are you building on Sui too?');
  msg.run(1, 5, 'Yes! Sui wallet verification is on the roadmap 🚀');

  console.log('[DB] Seed complete.');
}

module.exports = db;
