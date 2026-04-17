const Database = require('better-sqlite3');
const db = new Database('server/ripple.db');

console.log('--- FOLLOWS COLUMNS ---');
try {
    const columns = db.prepare("PRAGMA table_info(follows)").all();
    console.log(columns);
} catch (e) {
    console.log('Follows table missing or error:', e.message);
}

db.close();
