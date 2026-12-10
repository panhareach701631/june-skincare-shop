const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const { isUuid } = require('../../utils/validators');

const router = express.Router();
router.use(requireAdminAuth);

router.get('/zones', async (_req, res, next) => {
  try {
    const resDb = await query(
      `SELECT * FROM delivery_zones ORDER BY is_enabled DESC, province ASC, zone_name ASC`
    );
    return res.json({
      zones: resDb.rows.map((z) => ({
        ...z,
        delivery_fee: Number(z.delivery_fee),
        free_delivery_threshold: z.free_delivery_threshold !== null ? Number(z.free_delivery_threshold) : null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/zones', async (req, res, next) => {
  try {
    const province = String(req.body?.province || '').trim();
    const zoneName = String(req.body?.zone_name || '').trim();
    const deliveryFee = Number(req.body?.delivery_fee ?? 0);
    const freeThreshold =
      req.body?.free_delivery_threshold !== '' &&
      req.body?.free_delivery_threshold !== null &&
      req.body?.free_delivery_threshold !== undefined
        ? Number(req.body.free_delivery_threshold)
        : null;
    const estimatedDays = String(req.body?.estimated_days || '1-2 business days').trim();
    const isEnabled = req.body?.is_enabled !== false;

    if (!province || !zoneName || Number.isNaN(deliveryFee) || deliveryFee < 0) {
      return res.status(400).json({ error: 'Province, zone name, and a valid non-negative delivery fee are required.' });
    }

    const inserted = await query(
      `INSERT INTO delivery_zones (province, zone_name, delivery_fee, free_delivery_threshold, estimated_days, is_enabled)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [province, zoneName, deliveryFee, freeThreshold, estimatedDays, isEnabled]
    );

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'delivery_zone_created', 'delivery_zone', $3, $4, $5)`,
      [req.admin.id, req.admin.full_name, inserted.rows[0].id, JSON.stringify({ province, zoneName, deliveryFee, freeThreshold }), req.ip]
    );

    return res.status(201).json({ zone: inserted.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'This province & zone name already exists.' });
    return next(err);
  }
});

router.put('/zones/:id', async (req, res, next) => {
  try {
    const zoneId = req.params.id;
    if (!isUuid(zoneId)) return res.status(400).json({ error: 'Invalid delivery zone ID.' });

    const province = String(req.body?.province || '').trim();
    const zoneName = String(req.body?.zone_name || '').trim();
    const deliveryFee = Number(req.body?.delivery_fee);
    const freeThreshold =
      req.body?.free_delivery_threshold !== '' &&
      req.body?.free_delivery_threshold !== null &&
      req.body?.free_delivery_threshold !== undefined
        ? Number(req.body.free_delivery_threshold)
        : null;
    const estimatedDays = String(req.body?.estimated_days || '1-2 business days').trim();
    const isEnabled = Boolean(req.body?.is_enabled);

    if (!province || !zoneName || Number.isNaN(deliveryFee) || deliveryFee < 0) {
      return res.status(400).json({ error: 'Province, zone name, and valid delivery fee are required.' });
    }

    const updated = await query(
      `UPDATE delivery_zones
       SET province = $1, zone_name = $2, delivery_fee = $3,
           free_delivery_threshold = $4, estimated_days = $5, is_enabled = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [province, zoneName, deliveryFee, freeThreshold, estimatedDays, isEnabled, zoneId]
    );

    if (updated.rows.length === 0) return res.status(404).json({ error: 'Delivery zone not found.' });

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'delivery_zone_updated', 'delivery_zone', $3, $4, $5)`,
      [req.admin.id, req.admin.full_name, zoneId, JSON.stringify({ province, zoneName, deliveryFee, freeThreshold, isEnabled }), req.ip]
    );

    return res.json({ zone: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.delete('/zones/:id', async (req, res, next) => {
  try {
    const zoneId = req.params.id;
    if (!isUuid(zoneId)) return res.status(400).json({ error: 'Invalid delivery zone ID.' });
    await query(`DELETE FROM delivery_zones WHERE id = $1`, [zoneId]);
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
