const config = require('./config/env');
const { initDb, closeDb, getDriverMode } = require('./config/db');
const { seedDatabase } = require('./db/seed');
const { createApp } = require('./app');
const telegramService = require('./services/telegramService');
const { startDevPolling, stopDevPolling } = require('./services/telegramPolling');

async function start() {
  await initDb();

  // Auto-run migrations and idempotent seed in local PGlite dev mode so first run works immediately
  if (!config.databaseUrl && !config.isProduction) {
    await seedDatabase({ silent: true });
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[june-api] June Skincare Shop API running on http://localhost:${config.port}`);
    console.log(`[june-api] Database driver: ${getDriverMode()}`);
    console.log(
      `[june-api] Telegram Bot (@${telegramService.getBotUsername()}): ${
        config.telegram.botToken ? 'Configured' : 'Not configured (set TELEGRAM_BOT_TOKEN in backend/.env)'
      }`
    );

    if (!config.isProduction && process.env.TELEGRAM_POLLING_DEV === 'true' && config.telegram.botToken) {
      startDevPolling();
    }
  });

  // Periodic background retry for failed Telegram notifications (every 2 minutes while awake)
  const retryInterval = setInterval(() => {
    telegramService.retryFailedMessages().catch((err) => {
      console.warn('[telegram-retry] Background retry failed:', err.message);
    });
  }, 2 * 60 * 1000);
  retryInterval.unref();

  const shutdown = async () => {
    stopDevPolling();
    clearInterval(retryInterval);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[june-api] Failed to start server:', err);
  process.exit(1);
});
