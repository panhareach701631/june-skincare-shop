const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const { uploadImage } = require('../../middleware/upload');
const storageService = require('../../services/storageService');
const telegramService = require('../../services/telegramService');

const router = express.Router();
router.use(requireAdminAuth);

router.get('/', async (_req, res, next) => {
  try {
    const resDb = await query(`SELECT key, value, description, is_public, updated_at FROM settings ORDER BY key ASC`);
    const settings = {};
    for (const r of resDb.rows) {
      settings[r.key] = r.value;
    }
    return res.json({ settings, rows: resDb.rows });
  } catch (err) {
    return next(err);
  }
});

router.put('/', async (req, res, next) => {
  try {
    const updates = req.body?.settings || req.body || {};
    const allowedKeys = new Set([
      'shop_name',
      'shop_tagline',
      'shop_logo_url',
      'shop_phone',
      'shop_email',
      'shop_address',
      'shop_hours',
      'telegram_bot_username',
      'khqr_image_url',
      'khqr_account_name',
      'khqr_instructions',
      'promo_banner_text',
      'social_instagram',
      'social_facebook',
      'social_telegram',
      'mini_app_url',
      'notify_on_registration',
      'notify_on_new_order',
      'notify_on_status_change',
      'notify_on_payment_proof',
    ]);

    const privateKeys = new Set([
      'notify_on_registration',
      'notify_on_new_order',
      'notify_on_status_change',
      'notify_on_payment_proof',
    ]);

    const changed = [];
    for (const [key, val] of Object.entries(updates)) {
      if (!allowedKeys.has(key)) continue;
      const isPublic = !privateKeys.has(key);
      await query(
        `INSERT INTO settings (key, value, is_public, updated_by, updated_at)
         VALUES ($1, $2, $3::boolean, $4, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_public = EXCLUDED.is_public, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [key, String(val ?? ''), isPublic, req.admin.id]
      );
      changed.push(key);
    }

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'settings_updated', 'settings', 'global', $3, $4)`,
      [req.admin.id, req.admin.full_name, JSON.stringify({ keys: changed }), req.ip]
    );

    const resDb = await query(`SELECT key, value FROM settings ORDER BY key ASC`);
    const settings = {};
    for (const r of resDb.rows) settings[r.key] = r.value;
    return res.json({ settings, updated_keys: changed });
  } catch (err) {
    return next(err);
  }
});

router.post('/upload/:target', uploadImage.single('image'), async (req, res, next) => {
  try {
    const target = req.params.target;
    if (!['khqr', 'logo'].includes(target)) {
      return res.status(400).json({ error: 'Upload target must be "khqr" or "logo".' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an image file.' });
    }

    const saved = await storageService.uploadPublicFile(req.file, 'branding');
    const settingKey = target === 'khqr' ? 'khqr_image_url' : 'shop_logo_url';

    await query(
      `INSERT INTO settings (key, value, is_public, updated_by, updated_at)
       VALUES ($1, $2, TRUE, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [settingKey, saved.url, req.admin.id]
    );

    return res.json({ key: settingKey, url: saved.url });
  } catch (err) {
    return next(err);
  }
});

router.get('/audit-logs', async (_req, res, next) => {
  try {
    const logsRes = await query(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100`
    );
    return res.json({ logs: logsRes.rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/telegram/retry-failed', async (_req, res, next) => {
  try {
    const result = await telegramService.retryFailedMessages({ forceAll: true });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
