const config = require('./config/env');
const { initDb, closeDb, getDriverMode } = require('./config/db');
const { seedDatabase } = require('./db/seed');
const { createApp } = require('./app');
const telegramService = require('./services/telegramService');
const telegramClient = require('./services/telegramClient');
const realtimeService = require('./services/realtimeService');
const { startDevPolling, stopDevPolling } = require('./services/telegramPolling');

/**
 * In production HTTPS deployments (e.g. Render), automatically sync the Telegram Webhook,
 * slash commands (/start, /shop, /orders, /help), and Telegram Mini App "Open Shop" Menu Button.
 */
async function syncProductionTelegramSetup() {
  if (!config.isProduction || !config.telegram.botToken) return;

  const backendUrl = (config.backendPublicUrl || '').replace(/\/+$/, '');
  const frontendUrl = (config.frontendUrl || '').replace(/\/+$/, '');

  try {
    if (backendUrl.startsWith('https://')) {
      const webhookUrl = `${backendUrl}/api/telegram/webhook`;
      await telegramClient.setWebhook(webhookUrl, config.telegram.webhookSecret);
      console.log(`[telegram-sync] Production webhook active -> ${webhookUrl}`);
    }

    await telegramClient.callApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Welcome & connect order updates' },
        { command: 'shop', description: 'Open June Skincare Shop Mini App' },
        { command: 'orders', description: 'View my recent skincare orders' },
        { command: 'help', description: 'Help & store contact info' },
      ],
    });

    if (frontendUrl.startsWith('https://')) {
      await telegramClient.callApi('setChatMenuButton', {
        menu_button: {
          type: 'web_app',
          text: 'Open Shop',
          web_app: { url: frontendUrl },
        },
      });
      console.log(`[telegram-sync] Telegram Mini App Menu Button active -> ${frontendUrl}`);
    }
  } catch (err) {
    console.warn('[telegram-sync] Could not sync Telegram webhook/menu on startup:', err.message);
  }
}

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

    if (config.isProduction && config.telegram.botToken) {
      syncProductionTelegramSetup();
    } else if (!config.isProduction && process.env.TELEGRAM_POLLING_DEV === 'true' && config.telegram.botToken) {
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
    realtimeService.closeAllStreams();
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
