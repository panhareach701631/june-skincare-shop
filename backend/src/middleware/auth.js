const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { query } = require('../config/db');

function parseDurationMs(expiresIn) {
  const str = String(expiresIn || '12h').trim();
  const match = str.match(/^(\d+)([smhd])$/i);
  if (!match) return 12 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return val * (multipliers[unit] || 3600000);
}

/**
 * Create a signed JWT + persistent DB session row (supports real logout & expiration).
 */
async function createUserSession({
  userType,
  user,
  authMethod = 'password',
  ipAddress = null,
  userAgent = null,
  expiresIn = userType === 'admin' ? config.jwtExpiresIn : '7d',
}) {
  const jti = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + parseDurationMs(expiresIn));

  await query(
    `INSERT INTO user_sessions (user_type, user_id, token_jti, auth_method, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userType, user.id, jti, authMethod, ipAddress, userAgent ? String(userAgent).slice(0, 300) : null, expiresAt.toISOString()]
  );

  const token = jwt.sign(
    {
      sub: user.id,
      jti,
      type: userType,
      role: user.role || (userType === 'admin' ? 'admin' : 'customer'),
      email: user.email || null,
      full_name: user.full_name || '',
    },
    config.jwtSecret,
    { expiresIn }
  );

  return { token, jti, expiresAt: expiresAt.toISOString() };
}

/**
 * Backward-compatible helper for signing admin JWT (still supported if called directly).
 */
function signAdminToken(admin) {
  return jwt.sign(
    {
      sub: admin.id,
      type: 'admin',
      email: admin.email,
      role: admin.role,
      full_name: admin.full_name,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

async function verifySessionJtiIfPresent(decoded) {
  if (!decoded.jti) return true; // legacy tokens without jti remain valid until expiry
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

async function requireAdminAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return res.status(401).json({ error: 'Administrator authentication required.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, config.jwtSecret);
    } catch (_) {
      return res.status(401).json({ error: 'Invalid or expired administrator session.' });
    }

    if (decoded.type && decoded.type !== 'admin') {
      return res.status(403).json({ error: 'Administrator privileges required.' });
    }

    const sessionValid = await verifySessionJtiIfPresent(decoded);
    if (!sessionValid) {
      return res.status(401).json({ error: 'Your session has been signed out or expired.' });
    }

    const adminRes = await query(
      `SELECT id, email, full_name, role, telegram_user_id, is_active
       FROM admin_users WHERE id = $1 LIMIT 1`,
      [decoded.sub]
    );

    if (adminRes.rows.length === 0 || !adminRes.rows[0].is_active) {
      return res.status(403).json({ error: 'Administrator account is inactive or unauthorized.' });
    }

    req.admin = adminRes.rows[0];
    req.sessionJti = decoded.jti || null;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function resolveCustomerFromHeader(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!token) return { customer: null, error: null };

  let decoded;
  try {
    decoded = jwt.verify(token, config.jwtSecret);
  } catch (_) {
    return { customer: null, error: 'Invalid or expired session. Please sign in again.', status: 401 };
  }

  if (decoded.type !== 'customer') {
    return { customer: null, error: 'Customer authentication required.', status: 403 };
  }

  const sessionValid = await verifySessionJtiIfPresent(decoded);
  if (!sessionValid) {
    return { customer: null, error: 'Session expired or signed out. Please sign in again.', status: 401 };
  }

  const custRes = await query(
    `SELECT id, full_name, email, phone, default_province, default_address,
            telegram_user_id, telegram_username, telegram_first_name, telegram_photo_url,
            role, account_status, total_orders, total_spent, last_login_at, created_at
     FROM customers WHERE id = $1 LIMIT 1`,
    [decoded.sub]
  );

  if (custRes.rows.length === 0) {
    return { customer: null, error: 'Account not found.', status: 401 };
  }

  const customer = custRes.rows[0];
  if (customer.account_status && customer.account_status !== 'active') {
    return {
      customer: null,
      error: `Your account is currently ${customer.account_status}. Please contact support.`,
      status: 403,
    };
  }

  return { customer, jti: decoded.jti || null, error: null };
}

async function requireCustomerAuth(req, res, next) {
  try {
    const { customer, jti, error, status } = await resolveCustomerFromHeader(req);
    if (!customer) {
      return res.status(status || 401).json({ error: error || 'Please sign in to access your account.' });
    }
    req.customer = customer;
    req.sessionJti = jti;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function optionalCustomerAuth(req, _res, next) {
  try {
    const { customer, jti } = await resolveCustomerFromHeader(req);
    if (customer) {
      req.customer = customer;
      req.sessionJti = jti;
    }
    return next();
  } catch (_) {
    return next();
  }
}

module.exports = {
  createUserSession,
  signAdminToken,
  requireAdminAuth,
  requireCustomerAuth,
  optionalCustomerAuth,
};
