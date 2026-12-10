const express = require('express');
const crypto = require('crypto');
const { query } = require('../config/db');
const { validateCheckoutPayload, isUuid } = require('../utils/validators');
const orderService = require('../services/orderService');
const paymentService = require('../services/paymentService');
const telegramService = require('../services/telegramService');
const { checkoutLimiter, trackingLimiter } = require('../middleware/rateLimiter');
const { optionalCustomerAuth } = require('../middleware/auth');
const { uploadProof } = require('../middleware/upload');

const router = express.Router();

/**
 * POST /api/orders
 * Supports both guest checkout AND authenticated customer / Telegram Mini App checkout.
 */
router.post('/', checkoutLimiter, optionalCustomerAuth, async (req, res, next) => {
  try {
    const validation = validateCheckoutPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: validation.errors[0],
        errors: validation.errors,
      });
    }

    const result = await orderService.createGuestOrder(validation.data, req.body, req.customer || null);
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/orders/track
 * Secure order tracking via unguessable ?token=... OR (?orderNumber=JUNE0001&phone=012345678).
 */
router.get('/track', trackingLimiter, async (req, res, next) => {
  try {
    const { token, orderNumber, phone } = req.query;
    const order = await orderService.trackOrderSecure({
      trackingToken: token,
      orderNumber,
      phone,
    });
    return res.json({ order });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/orders/telegram/link-session
 * Generates a secure short-lived single-use Telegram deep-link token during checkout
 * (before the order is submitted), or for an existing order verified by tracking_token.
 * NEVER exposes customer PII in the deep-link parameter.
 */
router.post('/telegram/link-session', checkoutLimiter, async (req, res, next) => {
  try {
    const { checkout_session_id, order_id, tracking_token } = req.body || {};

    if (order_id) {
      if (!isUuid(order_id) || !tracking_token) {
        return res.status(403).json({ error: 'Valid order ID and tracking token are required.' });
      }
      const orderRes = await query(
        `SELECT id FROM orders WHERE id = $1 AND tracking_token = $2 LIMIT 1`,
        [order_id, tracking_token]
      );
      if (orderRes.rows.length === 0) {
        return res.status(403).json({ error: 'Order not found or unauthorized tracking token.' });
      }

      const link = await telegramService.createLinkToken({ orderId: order_id });
      return res.status(201).json({ ...link, order_id });
    }

    const sessionId =
      checkout_session_id && /^[a-zA-Z0-9_-]{12,96}$/.test(String(checkout_session_id))
        ? String(checkout_session_id)
        : `chk_${crypto.randomBytes(18).toString('base64url')}`;

    const link = await telegramService.createLinkToken({ checkoutSessionId: sessionId });
    return res.status(201).json({
      ...link,
      checkout_session_id: sessionId,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/orders/telegram/status
 * Polled gently by checkout or order confirmation UI to show live "Telegram Connected!" badge.
 */
router.get('/telegram/status', async (req, res, next) => {
  try {
    const { checkout_session_id, order_id, tracking_token } = req.query;

    if (order_id) {
      if (!isUuid(String(order_id)) || !tracking_token) {
        return res.status(403).json({ error: 'Valid order_id and tracking_token are required.' });
      }
      const orderRes = await query(
        `SELECT id FROM orders WHERE id = $1 AND tracking_token = $2 LIMIT 1`,
        [order_id, String(tracking_token)]
      );
      if (orderRes.rows.length === 0) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      const connRes = await query(
        `SELECT connection_status, telegram_username, telegram_first_name, linked_at
         FROM telegram_connections WHERE order_id = $1 AND connection_status = 'connected' LIMIT 1`,
        [order_id]
      );
      return res.json({
        connected: connRes.rows.length > 0,
        connection: connRes.rows[0] || null,
      });
    }

    if (checkout_session_id && /^[a-zA-Z0-9_-]{12,96}$/.test(String(checkout_session_id))) {
      const connRes = await query(
        `SELECT connection_status, telegram_username, telegram_first_name, linked_at
         FROM telegram_connections WHERE checkout_session_id = $1 AND connection_status = 'connected' LIMIT 1`,
        [String(checkout_session_id)]
      );
      return res.json({
        connected: connRes.rows.length > 0,
        connection: connRes.rows[0] || null,
      });
    }

    return res.status(400).json({ error: 'Provide checkout_session_id or order_id with tracking_token.' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/orders/:orderId/payment-proof
 * Customer uploads KHQR payment proof + transaction reference (secured by order tracking_token).
 */
router.post('/:orderId/payment-proof', checkoutLimiter, uploadProof.single('proof'), async (req, res, next) => {
  try {
    const result = await paymentService.submitKhqrProof({
      orderId: req.params.orderId,
      trackingToken: req.body?.tracking_token || req.headers['x-tracking-token'],
      file: req.file,
      transactionReference: req.body?.transaction_reference,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
