const config = require('../config/env');
const telegramClient = require('../services/telegramClient');

/**
 * Configures the official Telegram Bot Menu Button (launches Telegram Mini App)
 * and registers friendly slash commands (/start, /shop, /orders, /help).
 *
 * Usage:
 *   npm --prefix backend run set-miniapp -- https://your-frontend.vercel.app
 */
async function main() {
  const miniAppUrl = (process.argv[2] || config.frontendUrl || '').replace(/\/+$/, '');

  if (!config.telegram.botToken) {
    console.error('Missing TELEGRAM_BOT_TOKEN in backend/.env');
    process.exit(1);
  }

  // Register bot slash commands
  await telegramClient.callApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Welcome & connect order updates' },
      { command: 'shop', description: 'Open June Skincare Shop Mini App' },
      { command: 'orders', description: 'View my recent skincare orders' },
      { command: 'help', description: 'Help & store contact info' },
    ],
  });
  console.log('[set-miniapp] Bot commands registered (/start, /shop, /orders, /help).');

  if (!miniAppUrl.startsWith('https://')) {
    console.warn(
      `[set-miniapp] Skipped Menu Button because Telegram Mini Apps require a public HTTPS URL (got: "${miniAppUrl}").`
    );
    console.warn('Run again after deploying frontend to Vercel: npm --prefix backend run set-miniapp -- https://your-app.vercel.app');
    return;
  }

  await telegramClient.callApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Open Shop',
      web_app: { url: miniAppUrl },
    },
  });
  console.log(`[set-miniapp] Telegram Menu Button configured -> ${miniAppUrl}`);
}

main().catch((err) => {
  console.error('[set-miniapp] Failed:', err.message);
  process.exit(1);
});
