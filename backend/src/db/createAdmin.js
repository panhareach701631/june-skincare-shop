const bcrypt = require('bcryptjs');
const { query, closeDb } = require('../config/db');
const { runMigrations } = require('./migrate');

async function main() {
  const [, , email, password, fullName = 'June Admin', telegramUserId = null] = process.argv;
  if (!email || !password) {
    console.error('Usage: node src/db/createAdmin.js <email> <password> [fullName] [telegramUserId]');
    process.exit(1);
  }

  await runMigrations();
  const hash = await bcrypt.hash(password, 10);
  const tgId = telegramUserId && /^\d+$/.test(telegramUserId) ? Number(telegramUserId) : null;

  await query(
    `INSERT INTO admin_users (email, password_hash, full_name, role, telegram_user_id)
     VALUES ($1, $2, $3, 'admin', $4)
     ON CONFLICT (email) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       full_name = EXCLUDED.full_name,
       telegram_user_id = COALESCE(EXCLUDED.telegram_user_id, admin_users.telegram_user_id),
       is_active = TRUE,
       updated_at = NOW()`,
    [email.trim().toLowerCase(), hash, fullName, tgId]
  );

  console.log(`[create-admin] Admin ready: ${email}`);
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
