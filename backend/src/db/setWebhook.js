const config = require('../config/env');
const telegramClient = require('../services/telegramClient');

async function main() {
  const customUrl = process.argv[2];
  const webhookUrl = customUrl || `${config.backendPublicUrl}/api/telegram/webhook`;

  if (!config.telegram.botToken) {
    console.error('Missing TELEGRAM_BOT_TOKEN in backend/.env');
    process.exit(1);
  }
  if (!webhookUrl.startsWith('https://')) {
    console.error(`Telegram webhooks require HTTPS. Provided URL: ${webhookUrl}`);
    process.exit(1);
  }

  const result = await telegramClient.setWebhook(webhookUrl, config.telegram.webhookSecret);
  console.log('[set-webhook] Telegram webhook registered:', result);
}

main().catch((err) => {
  console.error('[set-webhook] Failed:', err.message);
  process.exit(1);
});
