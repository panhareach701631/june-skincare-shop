const fs = require('fs');
const path = require('path');
const { execSql, closeDb, getDriverMode } = require('../config/db');

async function runMigrations() {
  const migrationsDir = path.resolve(__dirname, '../../../database/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await execSql(sql);
  }

  return { driver: getDriverMode(), applied: files };
}

if (require.main === module) {
  runMigrations()
    .then((res) => {
      console.log(`[migrate] Success using ${res.driver}:`, res.applied.join(', '));
      return closeDb();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[migrate] Failed:', err);
      process.exit(1);
    });
}

module.exports = { runMigrations };
