const express = require('express');
const { query, getDriverMode } = require('../config/db');
const telegramClient = require('../services/telegramClient');
const telegramService = require('../services/telegramService');

const router = express.Router();

router.get('/', async (_req, res) => {
  try {
    await query('SELECT 1');
    return res.json({
      status: 'ok',
      service: 'june-skincare-shop-api',
      database: { connected: true, driver: getDriverMode() },
      telegram: {
        configured: telegramClient.isConfigured(),
        bot_username: telegramService.getBotUsername(),
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'degraded',
      database: { connected: false, error: err.message },
      timestamp: new Date().toISOString(),
    });
  }
});

module.exports = router;
