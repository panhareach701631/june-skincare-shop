const express = require('express');
const crypto = require('crypto');
const config = require('../config/env');
const telegramService = require('../services/telegramService');
const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');

const router = express.Router();

function verifyTelegramWebhookSecret(req) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET || config.telegram.webhookSecret;
  if (!expected) return false;

  const provided = req.headers['x-telegram-bot-api-secret-token'];
  if (!provided || typeof provided !== 'string') return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * POST /api/telegram/webhook
 * Official Telegram Bot API HTTPS webhook endpoint.
 * Strictly verifies X-Telegram-Bot-Api-Secret-Token before processing any update.
 */
router.post('/webhook', async (req, res, next) => {
  try {
    if (!verifyTelegramWebhookSecret(req)) {
      return res.status(401).json({ error: 'Unauthorized Telegram webhook request.' });
    }

    const update = req.body || {};

    // 1. Customer bot commands (/start, /shop, /orders, /help)
    if (update.message && typeof update.message.text === 'string') {
      const text = update.message.text.trim();
      if (text.startsWith('/')) {
        const result = await telegramService.handleBotCommand(update.message);
        return res.json({ ok: true, handled: 'bot_command', result });
      }
      return res.json({ ok: true, handled: 'message_ignored' });
    }

    // 2. Admin inline keyboard callback query
    if (update.callback_query) {
      const result = await orderService.handleTelegramAdminCallback(
        update.callback_query,
        paymentService
      );
      return res.json({ ok: true, handled: 'callback_query', result });
    }

    return res.json({ ok: true, handled: 'noop' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
