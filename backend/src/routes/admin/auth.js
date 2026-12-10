const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../../config/db');
const { createUserSession, requireAdminAuth } = require('../../middleware/auth');
const { authLimiter } = require('../../middleware/rateLimiter');

const router = express.Router();

async function recordAdminLoginAttempt({ userId = null, email = null, status = 'success', failureReason = null, req }) {
  try {
    await query(
      `INSERT INTO login_history (user_type, user_id, identifier, auth_method, status, failure_reason, ip_address, user_agent)
       VALUES ('admin', $1, $2, 'password', $3, $4, $5, $6)`,
      [
        userId,
        email,
        status,
        failureReason,
        req.ip || null,
        req.headers['user-agent'] ? String(req.headers['user-agent']).slice(0, 300) : null,
      ]
    );
  } catch (_) {
    // Non-blocking
  }
}

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const resDb = await query(
      `SELECT id, email, password_hash, full_name, role, telegram_user_id, is_active
       FROM admin_users WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    );

    if (resDb.rows.length === 0) {
      await recordAdminLoginAttempt({ email, status: 'failed', failureReason: 'not_found', req });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const admin = resDb.rows[0];
    if (!admin.is_active) {
      await recordAdminLoginAttempt({ userId: admin.id, email, status: 'failed', failureReason: 'account_disabled', req });
      return res.status(403).json({ error: 'This administrator account is disabled.' });
    }

    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      await recordAdminLoginAttempt({ userId: admin.id, email, status: 'failed', failureReason: 'invalid_password', req });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    await query(`UPDATE admin_users SET last_login_at = NOW() WHERE id = $1`, [admin.id]);
    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, ip_address)
       VALUES ('admin_web', $1, $2, 'admin_login', 'admin_user', $1, $3)`,
      [admin.id, admin.full_name, req.ip]
    );
    await recordAdminLoginAttempt({ userId: admin.id, email, status: 'success', req });

    const session = await createUserSession({
      userType: 'admin',
      user: admin,
      authMethod: 'password',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      token: session.token,
      expires_at: session.expiresAt,
      admin: {
        id: admin.id,
        email: admin.email,
        full_name: admin.full_name,
        role: admin.role,
        telegram_user_id: admin.telegram_user_id,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAdminAuth, (req, res) => {
  return res.json({ admin: req.admin });
});

router.post('/logout', requireAdminAuth, async (req, res, next) => {
  try {
    if (req.sessionJti) {
      await query(`UPDATE user_sessions SET revoked_at = NOW() WHERE token_jti = $1`, [req.sessionJti]);
    }
    return res.json({ ok: true, message: 'Administrator signed out securely.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
