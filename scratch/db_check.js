const Database = require('better-sqlite3');
const db = new Database('server/ripple.db');

console.log('--- TABLE LIST ---');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log(tables);

console.log('\n--- POSTS COLUMNS ---');
const columns = db.prepare("PRAGMA table_info(posts)").all();
console.log(columns);

db.close();
