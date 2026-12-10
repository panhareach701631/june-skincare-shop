const express = require('express');
const bcrypt = require('bcryptjs');
const { query, withTransaction } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const { isUuid } = require('../../utils/validators');
const { normalizePhone } = require('../../utils/formatters');

const router = express.Router();
router.use(requireAdminAuth);

/**
 * GET /api/admin/customers
 * Lists customers with search by name/phone, order counts, total spent, and latest order date.
 */
router.get('/', async (req, res, next) => {
  try {
    const { search = '' } = req.query;
    const params = [];
    let where = '';

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      where = `WHERE (c.full_name ILIKE $1 OR c.phone ILIKE $1 OR COALESCE(c.email, '') ILIKE $1 OR COALESCE(c.telegram_username, '') ILIKE $1 OR COALESCE(c.default_province, '') ILIKE $1)`;
    }

    const resDb = await query(
      `SELECT c.id, c.full_name, c.email, c.phone, c.default_province, c.default_address,
              c.telegram_user_id, c.telegram_username, c.telegram_first_name,
              c.role, COALESCE(c.account_status, 'active') AS account_status,
              c.last_login_at, c.total_orders, c.total_spent, c.created_at, c.updated_at,
              (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at,
              (
                c.telegram_user_id IS NOT NULL OR EXISTS (
                  SELECT 1 FROM telegram_connections tc
                  WHERE tc.customer_id = c.id AND tc.connection_status = 'connected'
                )
              ) AS telegram_connected
       FROM customers c
       ${where}
       ORDER BY COALESCE((SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id), c.last_login_at, c.created_at) DESC
       LIMIT 200`,
      params
    );

    return res.json({
      customers: resDb.rows.map((row) => ({
        ...row,
        total_orders: Number(row.total_orders || 0),
        total_spent: Number(row.total_spent || 0),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/customers/:id
 * Returns customer details and complete order history with items.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const customerId = req.params.id;
    if (!isUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const custRes = await query(
      `SELECT id, full_name, email, phone, default_province, default_address,
              telegram_user_id, telegram_username, telegram_first_name, telegram_photo_url,
              role, COALESCE(account_status, 'active') AS account_status,
              last_login_at, total_orders, total_spent, created_at, updated_at
       FROM customers WHERE id = $1`,
      [customerId]
    );
    if (custRes.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found.' });
    }
    const customer = custRes.rows[0];

    const [ordersRes, loginHistoryRes] = await Promise.all([
      query(
        `SELECT o.id, o.order_number, o.subtotal, o.delivery_fee, o.discount, o.total,
                o.payment_method, o.payment_status, o.order_status, o.created_at,
                EXISTS (
                  SELECT 1 FROM telegram_connections tc
                  WHERE tc.order_id = o.id AND tc.connection_status = 'connected'
                ) AS telegram_connected
         FROM orders o
         WHERE o.customer_id = $1
         ORDER BY o.created_at DESC`,
        [customerId]
      ),
      query(
        `SELECT id, auth_method, status, failure_reason, ip_address, created_at
         FROM login_history
         WHERE user_type = 'customer' AND user_id = $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [customerId]
      ),
    ]);

    const orderIds = ordersRes.rows.map((o) => o.id);
    const itemsByOrder = {};
    if (orderIds.length > 0) {
      const itemsRes = await query(
        `SELECT order_id, product_name, product_image_url, quantity, unit_price, line_total
         FROM order_items
         WHERE order_id = ANY($1::uuid[])
         ORDER BY created_at ASC`,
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
      customer: {
        ...customer,
        total_orders: Number(customer.total_orders || 0),
        total_spent: Number(customer.total_spent || 0),
      },
      orders: ordersRes.rows.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        discount: Number(o.discount),
        total: Number(o.total),
        items: itemsByOrder[o.id] || [],
      })),
      login_history: loginHistoryRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/customers/:id/status
 * Manage customer account status (active, suspended, disabled).
 * Immediately revokes active sessions when suspended or disabled.
 */
router.patch('/:id/status', async (req, res, next) => {
  try {
    const customerId = req.params.id;
    if (!isUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const nextStatus = String(req.body?.account_status || '').trim().toLowerCase();
    if (!['active', 'suspended', 'disabled'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Account status must be active, suspended, or disabled.' });
    }

    const updatedRes = await query(
      `UPDATE customers
       SET account_status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, full_name, email, phone, account_status, updated_at`,
      [nextStatus, customerId]
    );

    if (updatedRes.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    if (nextStatus !== 'active') {
      await query(
        `UPDATE user_sessions SET revoked_at = NOW()
         WHERE user_type = 'customer' AND user_id = $1 AND revoked_at IS NULL`,
        [customerId]
      );
    }

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'customer_status_updated', 'customer', $3, $4, $5)`,
      [
        req.admin.id,
        req.admin.full_name,
        customerId,
        JSON.stringify({ account_status: nextStatus }),
        req.ip,
      ]
    );

    return res.json({ customer: updatedRes.rows[0] });
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/admin/customers/:id
 * Full admin edit for customer profile, contact info, address, account status, and optional password reset.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const customerId = req.params.id;
    if (!isUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const existingRes = await query(`SELECT * FROM customers WHERE id = $1`, [customerId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found.' });
    }
    const existing = existingRes.rows[0];

    const fullName =
      req.body?.full_name !== undefined ? String(req.body.full_name).trim() : existing.full_name;
    if (fullName.length < 2 || fullName.length > 150) {
      return res.status(400).json({ error: 'Full name must be between 2 and 150 characters.' });
    }

    let email = existing.email;
    if (req.body?.email !== undefined) {
      const cleanEmail = String(req.body.email || '').trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (cleanEmail) {
        const dup = await query(
          `SELECT id FROM customers WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1`,
          [cleanEmail, customerId]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({ error: 'Another customer already uses this email address.' });
        }
      }
      email = cleanEmail || null;
    }

    let phone = existing.phone;
    if (req.body?.phone !== undefined && String(req.body.phone).trim() !== '') {
      const cleanPhone = normalizePhone(req.body.phone);
      if (cleanPhone.length < 8 || cleanPhone.length > 16) {
        return res.status(400).json({ error: 'Please enter a valid phone number (8 to 15 digits).' });
      }
      phone = cleanPhone;
    }

    const defaultProvince =
      req.body?.default_province !== undefined
        ? String(req.body.default_province || '').trim().slice(0, 120)
        : existing.default_province;

    let defaultAddress = existing.default_address;
    if (req.body?.default_address && typeof req.body.default_address === 'object') {
      defaultAddress = {
        province: String(req.body.default_address.province || defaultProvince || '').trim(),
        district: String(req.body.default_address.district || '').trim(),
        commune: String(req.body.default_address.commune || '').trim(),
        village: String(req.body.default_address.village || '').trim(),
        street: String(req.body.default_address.street || '').trim(),
      };
    }

    let accountStatus = existing.account_status || 'active';
    if (req.body?.account_status !== undefined) {
      const nextStatus = String(req.body.account_status).trim().toLowerCase();
      if (!['active', 'suspended', 'disabled'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Account status must be active, suspended, or disabled.' });
      }
      accountStatus = nextStatus;
    }

    let passwordHash = existing.password_hash;
    let passwordChanged = false;
    if (req.body?.new_password && String(req.body.new_password).trim().length > 0) {
      const rawPw = String(req.body.new_password);
      if (rawPw.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      passwordHash = await bcrypt.hash(rawPw, 10);
      passwordChanged = true;
    }

    const updatedRes = await query(
      `UPDATE customers
       SET full_name = $1,
           email = $2,
           phone = $3,
           default_province = $4,
           default_address = $5,
           account_status = $6,
           password_hash = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING id, full_name, email, phone, default_province, default_address,
                 telegram_user_id, telegram_username, telegram_first_name,
                 role, account_status, last_login_at, total_orders, total_spent, created_at, updated_at`,
      [
        fullName,
        email,
        phone,
        defaultProvince,
        defaultAddress ? JSON.stringify(defaultAddress) : null,
        accountStatus,
        passwordHash,
        customerId,
      ]
    );

    if (accountStatus !== 'active' || passwordChanged) {
      await query(
        `UPDATE user_sessions SET revoked_at = NOW()
         WHERE user_type = 'customer' AND user_id = $1 AND revoked_at IS NULL`,
        [customerId]
      );
    }

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'customer_updated', 'customer', $3, $4, $5)`,
      [
        req.admin.id,
        req.admin.full_name,
        customerId,
        JSON.stringify({ full_name: fullName, email, phone, account_status: accountStatus, password_reset: passwordChanged }),
        req.ip,
      ]
    );

    const row = updatedRes.rows[0];
    return res.json({
      customer: {
        ...row,
        total_orders: Number(row.total_orders || 0),
        total_spent: Number(row.total_spent || 0),
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/customers/:id/revoke-sessions
 * Forces sign-out across all devices for a customer immediately.
 */
router.post('/:id/revoke-sessions', async (req, res, next) => {
  try {
    const customerId = req.params.id;
    if (!isUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const revokedRes = await query(
      `UPDATE user_sessions SET revoked_at = NOW()
       WHERE user_type = 'customer' AND user_id = $1 AND revoked_at IS NULL
       RETURNING id`,
      [customerId]
    );

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'customer_sessions_revoked', 'customer', $3, $4, $5)`,
      [
        req.admin.id,
        req.admin.full_name,
        customerId,
        JSON.stringify({ revoked_count: revokedRes.rows.length }),
        req.ip,
      ]
    );

    return res.json({ ok: true, revoked_count: revokedRes.rows.length });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/admin/customers/:id
 * Safely deletes a customer account & active sessions while preserving existing order financials cleanly.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const customerId = req.params.id;
    if (!isUuid(customerId)) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }

    const deleted = await withTransaction(async (tx) => {
      const custRes = await tx.query(
        `SELECT id, full_name, email, phone FROM customers WHERE id = $1 FOR UPDATE`,
        [customerId]
      );
      if (custRes.rows.length === 0) {
        const err = new Error('Customer not found.');
        err.statusCode = 404;
        throw err;
      }
      const customer = custRes.rows[0];

      // 1. Delete active & past sessions and login history for this customer
      await tx.query(`DELETE FROM user_sessions WHERE user_type = 'customer' AND user_id = $1`, [customerId]);
      await tx.query(`DELETE FROM login_history WHERE user_type = 'customer' AND user_id = $1`, [customerId]);

      // 2. Detach historical orders & telegram connections cleanly so financial records stay consistent
      await tx.query(`UPDATE orders SET customer_id = NULL WHERE customer_id = $1`, [customerId]);
      await tx.query(`UPDATE telegram_connections SET customer_id = NULL WHERE customer_id = $1`, [customerId]);

      // 3. Delete customer record
      await tx.query(`DELETE FROM customers WHERE id = $1`, [customerId]);

      // 4. Write audit log
      await tx.query(
        `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
         VALUES ('admin_web', $1, $2, 'customer_deleted', 'customer', $3, $4, $5)`,
        [
          req.admin.id,
          req.admin.full_name,
          customerId,
          JSON.stringify({ full_name: customer.full_name, email: customer.email, phone: customer.phone }),
          req.ip,
        ]
      );

      return customer;
    });

    return res.json({ ok: true, deleted_customer: deleted });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
