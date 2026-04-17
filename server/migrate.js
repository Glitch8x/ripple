const Database = require('better-sqlite3');
const path = require('path');
const db = new Database(path.join(__dirname, 'ripple.db'));

console.log('--- STARTING MASTER MIGRATION ---');

try {
    // 1. Repair Posts Table
    console.log('Migrating Posts table...');
    const postsInfo = db.prepare("PRAGMA table_info(posts)").all();
    if (!postsInfo.find(c => c.name === 'reposts_count')) {
        db.prepare("ALTER TABLE posts ADD COLUMN reposts_count INTEGER DEFAULT 0").run();
        console.log('Added reposts_count to posts');
    }

    // 2. Create Reposts Table
    console.log('Ensuring Reposts table exists...');
    db.exec(`
        CREATE TABLE IF NOT EXISTS reposts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            original_post_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (original_post_id) REFERENCES posts(id)
        );
    `);
    console.log('Reposts table ready.');

    // 3. Ensure Notifications has correct type
    // SQLite doesn't strictly enforce column types/comments, but we'll ensure the table is robust
    db.exec(`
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
    `);

    // 4. Sanitize Follows Table (ensure INTEGER types if possible in a simple migration)
    // We won't re-create it to avoid data loss, but we ensure the table exists
    db.exec(`
        CREATE TABLE IF NOT EXISTS follows (
            follower_id INTEGER NOT NULL,
            following_id INTEGER NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (follower_id) REFERENCES users(id),
            FOREIGN KEY (following_id) REFERENCES users(id),
            PRIMARY KEY (follower_id, following_id)
        );
    `);

    console.log('--- MASTER MIGRATION COMPLETED SUCCESSFULLY ---');
} catch (err) {
    console.error('--- MIGRATION FAILED ---');
    console.error(err.message);
    process.exit(1);
} finally {
    db.close();
}
