const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { query } = require('../config/db');
const realtimeService = require('../services/realtimeService');

const router = express.Router();

async function verifyActiveSessionJti(decoded) {
  if (!decoded?.jti) return true;
  const res = await query(
    `SELECT id, revoked_at, expires_at FROM user_sessions WHERE token_jti = $1 LIMIT 1`,
    [decoded.jti]
  );
  if (res.rows.length === 0) return false;
  const row = res.rows[0];
  if (row.revoked_at) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) return false;
  return true;
}

/**
 * GET /api/realtime/events
 * Real-time SSE stream supporting 3 strictly authorized scopes:
 * - ?scope=admin&token=<adminJWT>
 * - ?scope=customer&token=<customerJWT>
 * - ?scope=order&tracking_token=<unguessableOrderTrackingToken>
 */
router.get('/events', async (req, res, next) => {
  try {
    const scope = String(req.query.scope || '').trim().toLowerCase();

    if (scope === 'admin') {
      const token = String(req.query.token || '').trim();
      if (!token) return res.status(401).json({ error: 'Admin token required for live stream.' });

      let decoded;
      try {
        decoded = jwt.verify(token, config.jwtSecret);
      } catch (_) {
        return res.status(401).json({ error: 'Invalid or expired admin session.' });
      }
      if (decoded.type && decoded.type !== 'admin') {
        return res.status(403).json({ error: 'Admin access required.' });
      }
      const sessionOk = await verifyActiveSessionJti(decoded);
      if (!sessionOk) return res.status(401).json({ error: 'Admin session revoked or expired.' });

      const adminRes = await query(
        `SELECT id FROM admin_users WHERE id = $1 AND is_active = TRUE LIMIT 1`,
        [decoded.sub]
      );
      if (adminRes.rows.length === 0) return res.status(403).json({ error: 'Admin inactive.' });

      realtimeService.registerStream('admin', req, res);
      return undefined;
    }

    if (scope === 'customer') {
      const token = String(req.query.token || '').trim();
      if (!token) return res.status(401).json({ error: 'Customer token required for live stream.' });

      let decoded;
      try {
        decoded = jwt.verify(token, config.jwtSecret);
      } catch (_) {
        return res.status(401).json({ error: 'Invalid or expired customer session.' });
      }
      if (decoded.type !== 'customer') {
        return res.status(403).json({ error: 'Customer access required.' });
      }
      const sessionOk = await verifyActiveSessionJti(decoded);
      if (!sessionOk) return res.status(401).json({ error: 'Session revoked or expired.' });

      realtimeService.registerStream(`customer:${decoded.sub}`, req, res);
      return undefined;
    }

    if (scope === 'order') {
      const trackingToken = String(req.query.tracking_token || '').trim();
      if (trackingToken.length < 16) {
        return res.status(403).json({ error: 'Valid order tracking token is required.' });
      }
      const ordRes = await query(
        `SELECT id FROM orders WHERE tracking_token = $1 LIMIT 1`,
        [trackingToken]
      );
      if (ordRes.rows.length === 0) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      realtimeService.registerStream(`order:${trackingToken}`, req, res);
      return undefined;
    }

    return res.status(400).json({ error: 'Unsupported realtime stream scope.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
