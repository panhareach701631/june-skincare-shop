const express = require('express');
const { query } = require('../config/db');
const { computeDeliveryFee } = require('../services/orderService');
const { isUuid } = require('../utils/validators');

const router = express.Router();

/**
 * GET /api/delivery-zones
 * Lists all enabled delivery zones configured by the admin.
 */
router.get('/', async (_req, res, next) => {
  try {
    const resDb = await query(
      `SELECT id, province, zone_name, delivery_fee, free_delivery_threshold, estimated_days
       FROM delivery_zones
       WHERE is_enabled = TRUE
       ORDER BY province ASC, delivery_fee ASC, zone_name ASC`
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

/**
 * POST /api/delivery-zones/calculate
 * Server-side delivery fee calculator preview for checkout UI.
 */
router.post('/calculate', async (req, res, next) => {
  try {
    const { delivery_zone_id, subtotal = 0 } = req.body || {};
    if (!isUuid(delivery_zone_id)) {
      return res.status(400).json({ error: 'Valid delivery_zone_id is required.' });
    }

    const zoneRes = await query(
      `SELECT * FROM delivery_zones WHERE id = $1 AND is_enabled = TRUE LIMIT 1`,
      [delivery_zone_id]
    );
    if (zoneRes.rows.length === 0) {
      return res.status(404).json({ error: 'Delivery zone is unavailable.' });
    }

    const zone = zoneRes.rows[0];
    const numericSubtotal = Math.max(0, Number(subtotal) || 0);
    const fee = computeDeliveryFee(zone, numericSubtotal);

    return res.json({
      delivery_zone_id: zone.id,
      province: zone.province,
      zone_name: zone.zone_name,
      delivery_fee: fee,
      free_delivery_threshold: zone.free_delivery_threshold !== null ? Number(zone.free_delivery_threshold) : null,
      is_free_delivery: fee === 0,
      estimated_days: zone.estimated_days,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
