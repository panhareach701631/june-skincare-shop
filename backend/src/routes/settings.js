const express = require('express');
const { query } = require('../config/db');

const router = express.Router();

/**
 * GET /api/settings/public
 * Safe public shop settings (NEVER exposes secrets or tokens).
 */
router.get('/public', async (_req, res, next) => {
  try {
    const resDb = await query(`SELECT key, value FROM settings WHERE is_public = TRUE`);
    const settings = {};
    for (const row of resDb.rows) {
      settings[row.key] = row.value;
    }
    return res.json({ settings });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
