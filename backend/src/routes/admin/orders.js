const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const orderService = require('../../services/orderService');
const telegramService = require('../../services/telegramService');
const storageService = require('../../services/storageService');
const { isUuid } = require('../../utils/validators');
const { getAllowedNextStatuses } = require('../../utils/statusMachine');

const router = express.Router();
router.use(requireAdminAuth);

/**
 * GET /api/admin/orders
 * Search & filter by status, payment method, payment status, date range.
 */
router.get('/', async (req, res, next) => {
  try {
    const {
      search = '',
      orderStatus = '',
      paymentMethod = '',
      paymentStatus = '',
      dateFrom = '',
      dateTo = '',
      page = '1',
      limit = '25',
    } = req.query;

    const conditions = [];
    const params = [];

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(
        `(o.order_number ILIKE $${params.length} OR o.customer_name ILIKE $${params.length} OR o.customer_phone ILIKE $${params.length})`
      );
    }
    if (orderStatus) {
      params.push(String(orderStatus).trim());
      conditions.push(`o.order_status = $${params.length}`);
    }
    if (paymentMethod) {
      params.push(String(paymentMethod).trim().toUpperCase());
      conditions.push(`o.payment_method = $${params.length}`);
    }
    if (paymentStatus) {
      params.push(String(paymentStatus).trim());
      conditions.push(`o.payment_status = $${params.length}`);
    }
    if (dateFrom) {
      params.push(String(dateFrom).trim());
      conditions.push(`o.created_at >= $${params.length}::timestamptz`);
    }
    if (dateTo) {
      params.push(`${String(dateTo).trim()}T23:59:59.999Z`);
      conditions.push(`o.created_at <= $${params.length}::timestamptz`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const offset = (pageNum - 1) * limitNum;

    const countRes = await query(`SELECT COUNT(*)::int AS total FROM orders o ${where}`, params);
    const ordersRes = await query(
      `SELECT o.*,
              dz.zone_name, dz.province AS zone_province,
              (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
              tc.connection_status AS telegram_status,
              tc.telegram_username,
              tc.telegram_first_name,
              p.transaction_reference,
              (p.proof_storage_path IS NOT NULL) AS has_payment_proof
       FROM orders o
       LEFT JOIN delivery_zones dz ON dz.id = o.delivery_zone_id
       LEFT JOIN telegram_connections tc ON tc.order_id = o.id AND tc.connection_status = 'connected'
       LEFT JOIN payments p ON p.order_id = o.id
       ${where}
       ORDER BY o.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limitNum, offset]
    );

    return res.json({
      orders: ordersRes.rows.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        discount: Number(o.discount),
        total: Number(o.total),
        telegram_connected: o.telegram_status === 'connected',
        allowed_next_statuses: getAllowedNextStatuses(o.order_status),
      })),
      pagination: {
        total: countRes.rows[0]?.total || 0,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil((countRes.rows[0]?.total || 0) / limitNum)),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const orderId = req.params.id;
    if (!isUuid(orderId)) return res.status(400).json({ error: 'Invalid order ID.' });

    const orderRes = await query(
      `SELECT o.*, dz.zone_name, dz.province AS zone_province
       FROM orders o
       LEFT JOIN delivery_zones dz ON dz.id = o.delivery_zone_id
       WHERE o.id = $1`,
      [orderId]
    );
    if (orderRes.rows.length === 0) return res.status(404).json({ error: 'Order not found.' });

    const [itemsRes, paymentRes, shipmentRes, historyRes, connRes, msgLogsRes] = await Promise.all([
      query(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`, [orderId]),
      query(`SELECT * FROM payments WHERE order_id = $1`, [orderId]),
      query(`SELECT * FROM shipments WHERE order_id = $1`, [orderId]),
      query(`SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`, [orderId]),
      query(`SELECT * FROM telegram_connections WHERE order_id = $1 LIMIT 1`, [orderId]),
      query(
        `SELECT id, message_id, message_type, sent_status, error_message, retry_count, is_primary_card, created_at
         FROM telegram_message_logs WHERE order_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [orderId]
      ),
    ]);

    const payment = paymentRes.rows[0] || null;
    if (payment && payment.proof_storage_path) {
      payment.proof_access_url = await storageService.getPaymentProofAccessUrl(
        payment.id,
        payment.proof_storage_path
      );
    }

    const order = orderRes.rows[0];
    return res.json({
      order: {
        ...order,
        subtotal: Number(order.subtotal),
        delivery_fee: Number(order.delivery_fee),
        discount: Number(order.discount),
        total: Number(order.total),
        allowed_next_statuses: getAllowedNextStatuses(order.order_status),
        tracking_url: telegramService.buildTrackingUrl(order),
      },
      items: itemsRes.rows.map((i) => ({
        ...i,
        unit_price: Number(i.unit_price),
        original_price: Number(i.original_price),
        line_total: Number(i.line_total),
      })),
      payment,
      shipment: shipmentRes.rows[0] || null,
      status_history: historyRes.rows,
      telegram_connection: connRes.rows[0] || null,
      telegram_logs: msgLogsRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/orders/:id/status
 * Transitions order status + updates shipment notes/tracking ref + notifies customer via Telegram.
 */
router.patch('/:id/status', async (req, res, next) => {
  try {
    const orderId = req.params.id;
    const { status, note, carrier, tracking_reference, delivery_notes } = req.body || {};
    if (!status) return res.status(400).json({ error: 'Target status is required.' });

    const result = await orderService.transitionOrderStatus({
      orderId,
      nextStatus: String(status).trim().toLowerCase(),
      actorType: 'admin_web',
      actorId: req.admin.id,
      actorName: req.admin.full_name,
      note: note ? String(note).trim() : null,
      carrier: carrier !== undefined ? String(carrier).trim() : undefined,
      trackingReference: tracking_reference !== undefined ? String(tracking_reference).trim() : undefined,
      deliveryNotes: delivery_notes !== undefined ? String(delivery_notes).trim() : undefined,
      ipAddress: req.ip,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/orders/:id/shipment
 * Updates carrier, tracking_reference, or delivery_notes without changing status.
 */
router.patch('/:id/shipment', async (req, res, next) => {
  try {
    const orderId = req.params.id;
    if (!isUuid(orderId)) return res.status(400).json({ error: 'Invalid order ID.' });
    const { carrier, tracking_reference, delivery_notes } = req.body || {};

    const updated = await query(
      `UPDATE shipments
       SET carrier = COALESCE($1, carrier),
           tracking_reference = COALESCE($2, tracking_reference),
           delivery_notes = COALESCE($3, delivery_notes),
           updated_at = NOW()
       WHERE order_id = $4
       RETURNING *`,
      [
        carrier !== undefined ? String(carrier).trim() : null,
        tracking_reference !== undefined ? String(tracking_reference).trim() : null,
        delivery_notes !== undefined ? String(delivery_notes).trim() : null,
        orderId,
      ]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Shipment not found.' });

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'shipment_updated', 'order', $3, $4, $5)`,
      [req.admin.id, req.admin.full_name, orderId, JSON.stringify({ carrier, tracking_reference, delivery_notes }), req.ip]
    );

    return res.json({ shipment: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/orders/:id/telegram/retry
 * Retries any failed Telegram notifications for this order.
 */
router.post('/:id/telegram/retry', async (req, res, next) => {
  try {
    const orderId = req.params.id;
    if (!isUuid(orderId)) return res.status(400).json({ error: 'Invalid order ID.' });
    const stats = await telegramService.retryFailedMessages({ forceAll: true, orderId });
    return res.json(stats);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
