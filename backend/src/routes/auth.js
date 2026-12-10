const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { query, withTransaction } = require('../config/db');
const { createUserSession, requireCustomerAuth } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');
const { verifyTelegramInitData } = require('../utils/telegramInitData');
const { normalizePhone } = require('../utils/formatters');
const telegramService = require('../services/telegramService');

const router = express.Router();

function sanitizeCustomer(row) {
  if (!row) return null;
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email || null,
    phone: row.phone || '',
    default_province: row.default_province || '',
    default_address: row.default_address || null,
    telegram_user_id: row.telegram_user_id ? Number(row.telegram_user_id) : null,
    telegram_username: row.telegram_username || null,
    telegram_first_name: row.telegram_first_name || null,
    telegram_photo_url: row.telegram_photo_url || null,
    role: row.role || 'customer',
    account_status: row.account_status || 'active',
    total_orders: Number(row.total_orders || 0),
    total_spent: Number(row.total_spent || 0),
    last_login_at: row.last_login_at || null,
    created_at: row.created_at,
  };
}

async function recordLoginHistory({
  userType = 'customer',
  userId = null,
  identifier = null,
  authMethod = 'password',
  status = 'success',
  failureReason = null,
  req,
}) {
  await query(
    `INSERT INTO login_history (user_type, user_id, identifier, auth_method, status, failure_reason, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      userType,
      userId,
      identifier ? String(identifier).slice(0, 255) : null,
      authMethod,
      status,
      failureReason,
      req?.ip || null,
      req?.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 300) : null,
    ]
  );
}

/**
 * POST /api/auth/register
 * Customer registration (optional; guest checkout remains 100% supported).
 * Reuses existing guest customer record by normalized phone if present (prevents duplicate accounts!).
 */
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const rawPhone = String(req.body?.phone || '').trim();
    const phone = normalizePhone(rawPhone);
    const password = String(req.body?.password || '');

    if (fullName.length < 2 || fullName.length > 150) {
      return res.status(400).json({ error: 'Full name must be between 2 and 150 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!/^\+?\d{8,15}$/.test(phone)) {
      return res.status(400).json({ error: 'Please enter a valid phone number (8 to 15 digits).' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const customer = await withTransaction(async (tx) => {
      const existingEmail = await tx.query(
        `SELECT id FROM customers WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );
      if (existingEmail.rows.length > 0) {
        const err = new Error('An account with this email already exists. Please sign in.');
        err.statusCode = 409;
        throw err;
      }

      // Link to an existing guest customer record by phone if they previously ordered as a guest
      const existingGuest = await tx.query(
        `SELECT * FROM customers WHERE phone = $1 AND password_hash IS NULL ORDER BY created_at ASC LIMIT 1 FOR UPDATE`,
        [phone]
      );

      if (existingGuest.rows.length > 0) {
        const updated = await tx.query(
          `UPDATE customers
           SET full_name = $1, email = $2, password_hash = $3, role = 'customer',
               account_status = 'active', last_login_at = NOW(), updated_at = NOW()
           WHERE id = $4
           RETURNING *`,
          [fullName, email, passwordHash, existingGuest.rows[0].id]
        );
        return updated.rows[0];
      }

      const inserted = await tx.query(
        `INSERT INTO customers (full_name, email, phone, password_hash, role, account_status, last_login_at)
         VALUES ($1, $2, $3, $4, 'customer', 'active', NOW())
         RETURNING *`,
        [fullName, email, phone, passwordHash]
      );
      return inserted.rows[0];
    });

    const session = await createUserSession({
      userType: 'customer',
      user: customer,
      authMethod: 'password',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    await recordLoginHistory({
      userId: customer.id,
      identifier: email,
      authMethod: 'password',
      status: 'success',
      req,
    });

    // Notify admin Telegram group of new registration (respects admin notification setting)
    await telegramService.notifyNewRegistration(customer, 'Website Registration').catch(() => {});

    return res.status(201).json({
      token: session.token,
      expires_at: session.expiresAt,
      customer: sanitizeCustomer(customer),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/login
 * Customer login using email OR phone number + password.
 */
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const identifier = String(req.body?.email || req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email (or phone) and password are required.' });
    }

    const isEmail = identifier.includes('@');
    const lookupVal = isEmail ? identifier.toLowerCase() : normalizePhone(identifier);

    const custRes = await query(
      isEmail
        ? `SELECT * FROM customers WHERE LOWER(email) = $1 LIMIT 1`
        : `SELECT * FROM customers WHERE phone = $1 AND password_hash IS NOT NULL LIMIT 1`,
      [lookupVal]
    );

    if (custRes.rows.length === 0 || !custRes.rows[0].password_hash) {
      await recordLoginHistory({
        identifier,
        authMethod: 'password',
        status: 'failed',
        failureReason: 'Invalid credentials',
        req,
      });
      return res.status(401).json({ error: 'Invalid email/phone or password.' });
    }

    const customer = custRes.rows[0];
    if (customer.account_status && customer.account_status !== 'active') {
      await recordLoginHistory({
        userId: customer.id,
        identifier,
        authMethod: 'password',
        status: 'failed',
        failureReason: `Account ${customer.account_status}`,
        req,
      });
      return res.status(403).json({
        error: `Your account is ${customer.account_status}. Please contact June Skincare Shop support.`,
      });
    }

    const valid = await bcrypt.compare(password, customer.password_hash);
    if (!valid) {
      await recordLoginHistory({
        userId: customer.id,
        identifier,
        authMethod: 'password',
        status: 'failed',
        failureReason: 'Wrong password',
        req,
      });
      return res.status(401).json({ error: 'Invalid email/phone or password.' });
    }

    await query(`UPDATE customers SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`, [
      customer.id,
    ]);

    const session = await createUserSession({
      userType: 'customer',
      user: customer,
      authMethod: 'password',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    await recordLoginHistory({
      userId: customer.id,
      identifier: customer.email || customer.phone,
      authMethod: 'password',
      status: 'success',
      req,
    });

    return res.json({
      token: session.token,
      expires_at: session.expiresAt,
      customer: sanitizeCustomer({ ...customer, last_login_at: new Date().toISOString() }),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/telegram-miniapp
 * Official Telegram Mini App authentication:
 * 1. Cryptographically verifies `initData` HMAC-SHA256 using backend TELEGRAM_BOT_TOKEN.
 * 2. Retrieves or creates the customer account by `telegram_user_id` (NEVER duplicates!).
 * 3. Creates a DB-backed session, records login history, and notifies on new registration.
 */
router.post('/telegram-miniapp', authLimiter, async (req, res, next) => {
  try {
    const initData = req.body?.initData;
    const botToken = process.env.TELEGRAM_BOT_TOKEN || config.telegram.botToken;

    const verified = verifyTelegramInitData(initData, botToken);
    if (!verified.valid) {
      await recordLoginHistory({
        identifier: 'telegram_mini_app',
        authMethod: 'telegram_mini_app',
        status: 'failed',
        failureReason: verified.error,
        req,
      });
      return res.status(401).json({ error: verified.error });
    }

    const tgUser = verified.user;
    const displayName =
      [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') ||
      tgUser.username ||
      `Telegram User ${tgUser.id}`;

    let isNewAccount = false;

    const customer = await withTransaction(async (tx) => {
      // 1. Look up existing customer by telegram_user_id (primary deduplication key)
      const existing = await tx.query(
        `SELECT * FROM customers WHERE telegram_user_id = $1 FOR UPDATE`,
        [tgUser.id]
      );

      if (existing.rows.length > 0) {
        const cur = existing.rows[0];
        if (cur.account_status && cur.account_status !== 'active') {
          const err = new Error(`Your account is currently ${cur.account_status}.`);
          err.statusCode = 403;
          throw err;
        }
        const updated = await tx.query(
          `UPDATE customers
           SET telegram_username = COALESCE($1, telegram_username),
               telegram_first_name = COALESCE($2, telegram_first_name),
               telegram_photo_url = COALESCE($3, telegram_photo_url),
               last_login_at = NOW(),
               updated_at = NOW()
           WHERE id = $4
           RETURNING *`,
          [tgUser.username, tgUser.first_name, tgUser.photo_url, cur.id]
        );
        return updated.rows[0];
      }

      // 2. Check if this Telegram user already connected an earlier guest order via telegram_connections
      const prevConn = await tx.query(
        `SELECT customer_id FROM telegram_connections
         WHERE (telegram_user_id = $1 OR telegram_chat_id = $1) AND customer_id IS NOT NULL
         ORDER BY linked_at DESC LIMIT 1`,
        [tgUser.id]
      );
      if (prevConn.rows.length > 0) {
        const linked = await tx.query(
          `UPDATE customers
           SET telegram_user_id = $1,
               telegram_username = $2,
               telegram_first_name = $3,
               telegram_photo_url = $4,
               last_login_at = NOW(),
               updated_at = NOW()
           WHERE id = $5
           RETURNING *`,
          [tgUser.id, tgUser.username, tgUser.first_name, tgUser.photo_url, prevConn.rows[0].customer_id]
        );
        if (linked.rows.length > 0) return linked.rows[0];
      }

      // 3. Create brand-new customer account for this Telegram user
      isNewAccount = true;
      const inserted = await tx.query(
        `INSERT INTO customers (
           full_name, phone, telegram_user_id, telegram_username,
           telegram_first_name, telegram_photo_url, role, account_status, last_login_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'customer', 'active', NOW())
         RETURNING *`,
        [
          displayName.slice(0, 150),
          `tg_${tgUser.id}`,
          tgUser.id,
          tgUser.username,
          tgUser.first_name,
          tgUser.photo_url,
        ]
      );
      return inserted.rows[0];
    });

    const session = await createUserSession({
      userType: 'customer',
      user: customer,
      authMethod: 'telegram_mini_app',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    await recordLoginHistory({
      userId: customer.id,
      identifier: tgUser.username ? `@${tgUser.username}` : `tg:${tgUser.id}`,
      authMethod: 'telegram_mini_app',
      status: 'success',
      req,
    });

    if (isNewAccount) {
      await telegramService.notifyNewRegistration(customer, 'Telegram Mini App').catch(() => {});
    }

    return res.json({
      token: session.token,
      expires_at: session.expiresAt,
      is_new_account: isNewAccount,
      customer: sanitizeCustomer(customer),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/me
 */
router.get('/me', requireCustomerAuth, (req, res) => {
  return res.json({ customer: sanitizeCustomer(req.customer) });
});

/**
 * PUT /api/auth/profile
 * Update customer profile details & saved default delivery address.
 */
router.put('/profile', requireCustomerAuth, async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || req.customer.full_name || '').trim();
    const rawPhone = String(req.body?.phone ?? req.customer.phone ?? '').trim();
    const emailInput = req.body?.email !== undefined ? String(req.body.email || '').trim().toLowerCase() : undefined;
    const defaultAddress = req.body?.default_address;

    if (fullName.length < 2 || fullName.length > 150) {
      return res.status(400).json({ error: 'Full name must be between 2 and 150 characters.' });
    }

    let phoneToSave = req.customer.phone;
    if (rawPhone && !rawPhone.startsWith('tg_')) {
      const normalized = normalizePhone(rawPhone);
      if (!/^\+?\d{8,15}$/.test(normalized)) {
        return res.status(400).json({ error: 'Please enter a valid phone number (8 to 15 digits).' });
      }
      phoneToSave = normalized;
    }

    let emailToSave = req.customer.email;
    if (emailInput !== undefined) {
      if (emailInput === '') {
        emailToSave = null;
      } else {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput)) {
          return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
        const dup = await query(
          `SELECT id FROM customers WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1`,
          [emailInput, req.customer.id]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ error: 'This email address is already used by another account.' });
        }
        emailToSave = emailInput;
      }
    }

    const updatedRes = await query(
      `UPDATE customers
       SET full_name = $1,
           phone = $2,
           email = $3,
           default_province = COALESCE($4, default_province),
           default_address = COALESCE($5::jsonb, default_address),
           updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [
        fullName,
        phoneToSave,
        emailToSave,
        defaultAddress?.province ? String(defaultAddress.province).trim() : null,
        defaultAddress && typeof defaultAddress === 'object' ? JSON.stringify(defaultAddress) : null,
        req.customer.id,
      ]
    );

    return res.json({ customer: sanitizeCustomer(updatedRes.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/my-orders
 * Returns all orders belonging to the authenticated customer with status history & items.
 */
router.get('/my-orders', requireCustomerAuth, async (req, res, next) => {
  try {
    const ordersRes = await query(
      `SELECT o.id, o.order_number, o.tracking_token, o.subtotal, o.delivery_fee, o.discount, o.total,
              o.payment_method, o.payment_status, o.order_status, o.delivery_address, o.created_at, o.updated_at,
              s.carrier, s.tracking_reference, s.delivery_notes
       FROM orders o
       LEFT JOIN shipments s ON s.order_id = o.id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [req.customer.id]
    );

    const orderIds = ordersRes.rows.map((o) => o.id);
    const itemsByOrder = {};
    if (orderIds.length > 0) {
      const itemsRes = await query(
        `SELECT order_id, product_name, product_image_url, quantity, unit_price, line_total
         FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY created_at ASC`,
        [orderIds]
      );
      for (const item of itemsRes.rows) {
        if (!itemsByOrder[item.order_id]) itemsByOrder[item.order_id] = [];
        itemsByOrder[item.order_id].push({
          ...item,
          unit_price: Number(item.unit_price),
          line_total: Number(item.line_total),
        });
      }
    }

    return res.json({
      orders: ordersRes.rows.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        discount: Number(o.discount),
        total: Number(o.total),
        items: itemsByOrder[o.id] || [],
      })),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/login-history
 */
router.get('/login-history', requireCustomerAuth, async (req, res, next) => {
  try {
    const historyRes = await query(
      `SELECT id, auth_method, status, ip_address, user_agent, created_at
       FROM login_history
       WHERE user_type = 'customer' AND user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.customer.id]
    );
    return res.json({ history: historyRes.rows });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/logout
 * Revokes the current server-side session token immediately.
 */
router.post('/logout', requireCustomerAuth, async (req, res, next) => {
  try {
    if (req.sessionJti) {
      await query(`UPDATE user_sessions SET revoked_at = NOW() WHERE token_jti = $1`, [
        req.sessionJti,
      ]);
    }
    return res.json({ ok: true, message: 'Signed out securely.' });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/logout-all
 * Revokes all active sessions for this customer across all devices.
 */
router.post('/logout-all', requireCustomerAuth, async (req, res, next) => {
  try {
    await query(
      `UPDATE user_sessions SET revoked_at = NOW()
       WHERE user_type = 'customer' AND user_id = $1 AND revoked_at IS NULL`,
      [req.customer.id]
    );
    return res.json({ ok: true, message: 'Signed out from all devices.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
