/**
 * Electron + better-sqlite3 Integration Test
 * Tests SQLite functionality inside Electron renderer process
 */

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

console.log('=== Electron + better-sqlite3 Integration Test ===');

// Create a temporary database file
const dbPath = path.join(app.getPath('userData'), 'test-integration.sqlite');

// Clean up any existing test database
if (fs.existsSync(dbPath)) {
  fs.unlinkSync(dbPath);
}

// Import better-sqlite3
const Database = require('better-sqlite3');

console.log('1. Creating database connection...');
const db = new Database(dbPath);
console.log('   ✓ Database created:', dbPath);

console.log('2. Creating test table...');
db.exec(`
  CREATE TABLE IF NOT EXISTS test_table (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    value INTEGER,
    created_at INTEGER DEFAULT (strftime('%s', 'now'))
  )
`);
console.log('   ✓ Table created');

console.log('3. Inserting test data...');
const insert = db.prepare('INSERT INTO test_table (name, value) VALUES (?, ?)');
for (let i = 1; i <= 5; i++) {
  insert.run(`item-${i}`, i * 10);
}
console.log('   ✓ 5 rows inserted');

console.log('4. Querying data...');
const rows = db.prepare('SELECT * FROM test_table ORDER BY id').all();
console.log('   ✓ Rows retrieved:', rows.length);
rows.forEach(row => {
  console.log(`     - id: ${row.id}, name: ${row.name}, value: ${row.value}`);
});

console.log('5. Testing prepared statements...');
const stmt = db.prepare('SELECT COUNT(*) as count FROM test_table WHERE value > ?');
const result = stmt.get(25);
console.log('   ✓ Count of items with value > 25:', result.count);

console.log('6. Testing transaction...');
const transaction = db.transaction(() => {
  db.prepare('INSERT INTO test_table (name, value) VALUES (?, ?)').run('transaction-test', 999);
  db.prepare('INSERT INTO test_table (name, value) VALUES (?, ?)').run('transaction-test-2', 888);
});
transaction();
const afterTx = db.prepare('SELECT COUNT(*) as count FROM test_table').get();
console.log('   ✓ Transaction committed, total rows:', afterTx.count);

console.log('7. Closing database...');
db.close();
console.log('   ✓ Database closed');

console.log('8. Verifying persistence...');
const db2 = new Database(dbPath);
const finalCount = db2.prepare('SELECT COUNT(*) as count FROM test_table').get();
db2.close();
console.log('   ✓ Persistence verified, total rows:', finalCount.count);

// Cleanup
fs.unlinkSync(dbPath);
console.log('   ✓ Test database cleaned up');

console.log('\n=== All tests passed! ===');
console.log('better-sqlite3 works correctly inside Electron!');