const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseCsvIds(value) {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((v) => v.trim())
    .filter((v) => /^-?\d+$/.test(v));
}

function parseOrigins(value) {
  if (!value) return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  return String(value)
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT) || 5000,
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  backendPublicUrl: (process.env.BACKEND_PUBLIC_URL || `http://localhost:${Number(process.env.PORT) || 5000}`).replace(/\/+$/, ''),
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS || process.env.FRONTEND_URL),

  // Database
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: process.env.DATABASE_SSL !== 'false',
  pgliteDataDir: (() => {
    const raw = process.env.PGLITE_DATA_DIR;
    if (!raw) return path.resolve(__dirname, '../../data/pglite');
    if (raw === 'memory://') return raw;
    return path.isAbsolute(raw) ? raw : path.resolve(__dirname, '../..', raw);
  })(),

  // Supabase Storage
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabasePublicBucket: process.env.SUPABASE_PUBLIC_BUCKET || 'june-public-assets',
  supabasePrivateBucket: process.env.SUPABASE_PRIVATE_BUCKET || 'june-payment-proofs',

  // Auth
  jwtSecret: process.env.JWT_SECRET || 'dev_only_june_skincare_jwt_secret_change_in_prod_918273645',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  adminDefaultEmail: process.env.ADMIN_DEFAULT_EMAIL || 'admin@juneskincare.shop',
  adminDefaultPassword: process.env.ADMIN_DEFAULT_PASSWORD || 'JuneAdmin2026!',

  // Telegram Bot (@JuneSkinCareShopBot)
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    botUsername: (process.env.TELEGRAM_BOT_USERNAME || 'JuneSkinCareShopBot').replace(/^@/, ''),
    adminGroupId: process.env.TELEGRAM_ADMIN_GROUP_ID || '',
    adminUserIds: parseCsvIds(process.env.TELEGRAM_ADMIN_USER_IDS),
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || 'dev_telegram_webhook_secret_change_me',
    apiBaseUrl: (process.env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').replace(/\/+$/, ''),
    linkTokenTtlMinutes: Math.max(5, Number(process.env.TELEGRAM_LINK_TOKEN_TTL_MINUTES) || 20),
  },
};

module.exports = config;
