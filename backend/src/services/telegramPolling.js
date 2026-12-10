const telegramClient = require('./telegramClient');
const telegramService = require('./telegramService');
const orderService = require('./orderService');
const paymentService = require('./paymentService');

let running = false;
let offset = 0;

/**
 * Local-development-only Telegram long polling bridge.
 * Lets developers test REAL two-way Telegram (/start deep links & admin inline buttons)
 * on http://localhost without exposing a public HTTPS webhook tunnel.
 * In production, always use HTTPS webhook POST /api/telegram/webhook instead.
 */
async function startDevPolling() {
  if (running || !telegramClient.isConfigured()) return;
  running = true;

  try {
    await telegramClient.deleteWebhook(false);
    const me = await telegramClient.getMe();
    console.log(`[telegram-dev-poll] Connected to @${me.username} (${me.first_name}). Listening for live updates...`);
  } catch (err) {
    console.error('[telegram-dev-poll] Failed to initialize:', err.message);
    running = false;
    return;
  }

  (async function loop() {
    while (running) {
      try {
        const updates = await telegramClient.getUpdates(offset, 20);
        for (const update of updates) {
          offset = Math.max(offset, update.update_id + 1);
          try {
            if (update.message && typeof update.message.text === 'string') {
              const text = update.message.text.trim();
              if (text.startsWith('/')) {
                await telegramService.handleBotCommand(update.message);
              }
            } else if (update.callback_query) {
              await orderService.handleTelegramAdminCallback(update.callback_query, paymentService);
            }
          } catch (handlerErr) {
            console.error('[telegram-dev-poll] Update handler error:', handlerErr.message);
          }
        }
      } catch (pollErr) {
        if (running) {
          console.warn('[telegram-dev-poll] Poll warning:', pollErr.message);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }
  })();
}

function stopDevPolling() {
  running = false;
}

module.exports = {
  startDevPolling,
  stopDevPolling,
};
