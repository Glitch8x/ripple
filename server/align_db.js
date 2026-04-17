const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'ripple.db');
const db = new Database(dbPath);

console.log('--- STARTING MASTER DB ALIGNMENT ---');

try {
    // 1. Drop old tables to ensure fresh schema
    console.log('Clearing old schema...');
    db.exec(`
        DROP TABLE IF EXISTS messages;
        DROP TABLE IF EXISTS notifications;
        DROP TABLE IF EXISTS bookmarks;
        DROP TABLE IF EXISTS reposts;
        DROP TABLE IF EXISTS follows;
        DROP TABLE IF EXISTS likes;
        DROP TABLE IF EXISTS post_hashtags;
        DROP TABLE IF EXISTS hashtags;
        DROP TABLE IF EXISTS comments;
        DROP TABLE IF EXISTS posts;
        DROP TABLE IF EXISTS users;
    `);

    // 2. Re-create schema based on database.js source of truth
    console.log('Building synchronized high-fidelity schema...');
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            handle TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT,
            google_id TEXT UNIQUE,
            bio TEXT,
            avatar TEXT DEFAULT 'https://i.pravatar.cc/150?u=default',
            banner TEXT DEFAULT 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809',
            is_verified INTEGER DEFAULT 0,
            followers_count INTEGER DEFAULT 0,
            following_count INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            content TEXT NOT NULL,
            image_url TEXT,
            likes_count INTEGER DEFAULT 0,
            comments_count INTEGER DEFAULT 0,
            reposts_count INTEGER DEFAULT 0,
            is_featured INTEGER DEFAULT 0,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            post_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            parent_id INTEGER,
            content TEXT NOT NULL,
            likes_count INTEGER DEFAULT 0,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (post_id) REFERENCES posts(id),
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (parent_id) REFERENCES comments(id)
        );

        CREATE TABLE IF NOT EXISTS reposts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            original_post_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (original_post_id) REFERENCES posts(id)
        );

        CREATE TABLE IF NOT EXISTS likes (
            user_id INTEGER NOT NULL,
            post_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (post_id) REFERENCES posts(id),
            PRIMARY KEY (user_id, post_id)
        );

        CREATE TABLE IF NOT EXISTS follows (
            follower_id INTEGER NOT NULL,
            following_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (follower_id) REFERENCES users(id),
            FOREIGN KEY (following_id) REFERENCES users(id),
            PRIMARY KEY (follower_id, following_id)
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            actor_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            post_id INTEGER,
            is_read INTEGER DEFAULT 0,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (actor_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_id INTEGER NOT NULL,
            receiver_id INTEGER NOT NULL,
            content TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (sender_id) REFERENCES users(id),
            FOREIGN KEY (receiver_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS bookmarks (
            user_id INTEGER NOT NULL,
            post_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (post_id) REFERENCES posts(id),
            PRIMARY KEY (user_id, post_id)
        );
    `);

    // 3. Re-seed fresh data
    console.log('Seeding fresh persistent data...');
    const hashedPassword = bcrypt.hashSync('password123', 10);
    
    const insertUser = db.prepare('INSERT INTO users (username, handle, email, password, bio, avatar, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?)');
    insertUser.run('Ripple Team', 'ripple', 'team@ripple.com', hashedPassword, 'Official Ripple account. Welcome to the fluid social network!', 'https://i.pravatar.cc/150?u=ripple', 1);
    insertUser.run('Jane Doe', 'janedoe', 'jane@example.com', hashedPassword, 'Adventurer & UI Designer', 'https://i.pravatar.cc/150?u=jane', 0);
    insertUser.run('Sarah Wilson', 'sarahw', 'sarah@example.com', hashedPassword, 'Coffee lover and photographer', 'https://i.pravatar.cc/150?u=sarah', 1);

    const insertPost = db.prepare('INSERT INTO posts (user_id, content, image_url, likes_count, comments_count, is_featured) VALUES (?, ?, ?, ?, ?, ?)');
    insertPost.run(1, 'Welcome to the future of social networking with Ripple! 🌊', 'https://images.unsplash.com/photo-1518770660439-4636190af475', 124, 12, 1);
    insertPost.run(2, 'Just joined Ripple. The glassmorphism is stunning! ✨ #design #ui', null, 45, 3, 0);
    insertPost.run(3, 'Check out this sunset from my trip! 🌅 #travel', 'https://images.unsplash.com/photo-1506744038136-46273834b3fb', 89, 5, 0);

    console.log('--- MASTER ALIGNMENT COMPLETED SUCCESSFULLY ---');
} catch (err) {
    console.error('Migration crash:', err.message);
    process.exit(1);
} finally {
    db.close();
}
