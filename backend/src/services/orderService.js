const crypto = require('crypto');
const { query, withTransaction } = require('../config/db');
const telegramService = require('./telegramService');
const telegramClient = require('./telegramClient');
const realtimeService = require('./realtimeService');
const {
  canTransitionOrderStatus,
  mapOrderStatusToShipmentStatus,
  ORDER_STATUS_LABELS,
} = require('../utils/statusMachine');
const { isUuid } = require('../utils/validators');
const { normalizePhone } = require('../utils/formatters');

function createAppError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
}

/**
 * Calculate authoritative delivery fee for a delivery zone and subtotal.
 */
function computeDeliveryFee(zone, subtotal) {
  const fee = Number(zone.delivery_fee || 0);
  const threshold = zone.free_delivery_threshold !== null && zone.free_delivery_threshold !== undefined
    ? Number(zone.free_delivery_threshold)
    : null;

  if (threshold !== null && subtotal >= threshold) {
    return 0;
  }
  return Number(fee.toFixed(2));
}

/**
 * Create an order inside a full PostgreSQL ACID transaction (supports both guest & logged-in / Telegram Mini App customers).
 * Independently recalculates prices, discounts, stock availability, delivery fee, and totals.
 */
async function createGuestOrder(payload, rawBody = {}, authenticatedCustomer = null) {
  // Consolidate duplicate product IDs in cart
  const qtyByProduct = new Map();
  for (const item of payload.items) {
    qtyByProduct.set(item.product_id, (qtyByProduct.get(item.product_id) || 0) + item.quantity);
  }
  const productIds = Array.from(qtyByProduct.keys()).sort();

  const created = await withTransaction(async (tx) => {
    // 1. Validate enabled delivery zone
    const zoneRes = await tx.query(
      `SELECT * FROM delivery_zones WHERE id = $1 AND is_enabled = TRUE`,
      [payload.delivery_zone_id]
    );
    if (zoneRes.rows.length === 0) {
      throw createAppError(400, 'Selected delivery zone is unavailable or disabled.');
    }
    const zone = zoneRes.rows[0];

    // 2. Lock and fetch products & inventory rows in deterministic ID order to avoid deadlocks
    const lineItems = [];
    let subtotal = 0;
    let totalDiscount = 0;

    for (const productId of productIds) {
      const requestedQty = qtyByProduct.get(productId);

      const prodRes = await tx.query(
        `SELECT p.id, p.name, p.price, p.discount_price, p.is_archived,
                b.name AS brand_name,
                inv.id AS inventory_id, inv.quantity AS stock_quantity,
                (SELECT pi.image_url FROM product_images pi
                 WHERE pi.product_id = p.id
                 ORDER BY pi.is_primary DESC, pi.display_order ASC LIMIT 1) AS primary_image
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         INNER JOIN inventory inv ON inv.product_id = p.id
         WHERE p.id = $1
         FOR UPDATE OF inv`,
        [productId]
      );

      if (prodRes.rows.length === 0 || prodRes.rows[0].is_archived) {
        throw createAppError(400, 'One or more products in your cart are no longer available.');
      }

      const prod = prodRes.rows[0];
      const availableStock = Number(prod.stock_quantity || 0);
      if (availableStock < requestedQty) {
        throw createAppError(
          409,
          `Insufficient stock for ${prod.name}. Only ${availableStock} remaining.`,
          { product_id: prod.id, available_stock: availableStock, requested: requestedQty }
        );
      }

      const originalPrice = Number(prod.price);
      const effectivePrice =
        prod.discount_price !== null && prod.discount_price !== undefined
          ? Number(prod.discount_price)
          : originalPrice;
      const unitDiscount = Math.max(0, Number((originalPrice - effectivePrice).toFixed(2)));
      const lineDiscount = Number((unitDiscount * requestedQty).toFixed(2));
      const lineTotal = Number((effectivePrice * requestedQty).toFixed(2));

      subtotal = Number((subtotal + lineTotal).toFixed(2));
      totalDiscount = Number((totalDiscount + lineDiscount).toFixed(2));

      // Deduct stock atomically
      await tx.query(
        `UPDATE inventory SET quantity = quantity - $1, updated_at = NOW() WHERE product_id = $2`,
        [requestedQty, productId]
      );

      lineItems.push({
        product_id: prod.id,
        product_name: prod.name,
        brand_name: prod.brand_name || null,
        product_image_url: prod.primary_image || null,
        unit_price: effectivePrice,
        original_price: originalPrice,
        discount_amount: lineDiscount,
        quantity: requestedQty,
        line_total: lineTotal,
      });
    }

    // 3. Calculate authoritative delivery fee and verify against optional client-submitted fee
    const calculatedDeliveryFee = computeDeliveryFee(zone, subtotal);
    if (
      rawBody.expected_delivery_fee !== undefined &&
      rawBody.expected_delivery_fee !== null &&
      rawBody.expected_delivery_fee !== ''
    ) {
      const submittedFee = Number(rawBody.expected_delivery_fee);
      if (Number.isNaN(submittedFee) || Math.abs(submittedFee - calculatedDeliveryFee) > 0.01) {
        throw createAppError(
          400,
          `Delivery fee mismatch. Expected $${calculatedDeliveryFee.toFixed(2)} for ${zone.zone_name}.`,
          { expected_delivery_fee: calculatedDeliveryFee }
        );
      }
    }

    const finalTotal = Number((subtotal + calculatedDeliveryFee).toFixed(2));

    // 4. Resolve customer record (use authenticated account if signed in to prevent duplicates; otherwise guest upsert by phone)
    let customerId;
    if (authenticatedCustomer && authenticatedCustomer.id) {
      customerId = authenticatedCustomer.id;
      const shouldUpdatePhone =
        !authenticatedCustomer.phone || String(authenticatedCustomer.phone).startsWith('tg_');
      await tx.query(
        `UPDATE customers
         SET full_name = $1,
             phone = CASE WHEN $6::boolean THEN $7::varchar ELSE phone END,
             default_province = $2,
             default_address = $3,
             total_orders = total_orders + 1,
             total_spent = total_spent + $4,
             updated_at = NOW()
         WHERE id = $5`,
        [
          payload.customer_name,
          payload.delivery_address.province,
          JSON.stringify(payload.delivery_address),
          finalTotal,
          customerId,
          shouldUpdatePhone,
          payload.normalized_phone,
        ]
      );
    } else {
      const existingCust = await tx.query(
        `SELECT id FROM customers WHERE phone = $1 ORDER BY created_at ASC LIMIT 1`,
        [payload.normalized_phone]
      );
      if (existingCust.rows.length > 0) {
        customerId = existingCust.rows[0].id;
        await tx.query(
          `UPDATE customers
           SET full_name = $1, default_province = $2, default_address = $3,
               total_orders = total_orders + 1, total_spent = total_spent + $4, updated_at = NOW()
           WHERE id = $5`,
          [
            payload.customer_name,
            payload.delivery_address.province,
            JSON.stringify(payload.delivery_address),
            finalTotal,
            customerId,
          ]
        );
      } else {
        const newCust = await tx.query(
          `INSERT INTO customers (full_name, phone, default_province, default_address, total_orders, total_spent)
           VALUES ($1, $2, $3, $4, 1, $5) RETURNING id`,
          [
            payload.customer_name,
            payload.normalized_phone,
            payload.delivery_address.province,
            JSON.stringify(payload.delivery_address),
            finalTotal,
          ]
        );
        customerId = newCust.rows[0].id;
      }
    }

    // 5. Generate unique sequential order number (#JUNE0001) & unguessable tracking token
    const seqRes = await tx.query(`SELECT nextval('order_number_seq') AS seq`);
    const seqNum = Number(seqRes.rows[0].seq);
    const orderNumber = `JUNE${String(seqNum).padStart(4, '0')}`;
    const trackingToken = crypto.randomBytes(24).toString('base64url');

    // 6. Insert order
    const orderRes = await tx.query(
      `INSERT INTO orders (
         order_number, tracking_token, customer_id, delivery_zone_id,
         customer_name, customer_phone, delivery_address, delivery_instructions,
         subtotal, delivery_fee, discount, total,
         payment_method, payment_status, order_status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending','pending')
       RETURNING *`,
      [
        orderNumber,
        trackingToken,
        customerId,
        zone.id,
        payload.customer_name,
        payload.customer_phone,
        JSON.stringify(payload.delivery_address),
        payload.delivery_instructions,
        subtotal,
        calculatedDeliveryFee,
        totalDiscount,
        finalTotal,
        payload.payment_method,
      ]
    );
    const order = orderRes.rows[0];

    // 7. Insert order items
    for (const li of lineItems) {
      await tx.query(
        `INSERT INTO order_items (
           order_id, product_id, product_name, brand_name, product_image_url,
           unit_price, original_price, discount_amount, quantity, line_total
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          order.id,
          li.product_id,
          li.product_name,
          li.brand_name,
          li.product_image_url,
          li.unit_price,
          li.original_price,
          li.discount_amount,
          li.quantity,
          li.line_total,
        ]
      );
    }

    // 8. Insert payment record (always starts pending; KHQR proof verified manually by admin)
    await tx.query(
      `INSERT INTO payments (order_id, payment_method, amount, status, transaction_reference)
       VALUES ($1, $2, $3, 'pending', $4)`,
      [order.id, payload.payment_method, finalTotal, payload.transaction_reference]
    );

    // 9. Insert shipment record
    await tx.query(
      `INSERT INTO shipments (order_id, delivery_zone_id, shipment_status)
       VALUES ($1, $2, 'pending')`,
      [order.id, zone.id]
    );

    // 10. Initial status history
    await tx.query(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by_type, note)
       VALUES ($1, NULL, 'pending', 'customer', 'Order placed via June Skincare Shop')`,
      [order.id]
    );

    // 11. Attach pre-checkout Telegram connection if customer already connected during checkout,
    // or auto-link if customer is authenticated via Telegram Mini App!
    let telegramConnected = false;
    if (payload.checkout_session_id) {
      const tgUpdate = await tx.query(
        `UPDATE telegram_connections
         SET order_id = $1, customer_id = $2, updated_at = NOW()
         WHERE checkout_session_id = $3 AND order_id IS NULL AND connection_status = 'connected'
         RETURNING id`,
        [order.id, customerId, payload.checkout_session_id]
      );
      telegramConnected = tgUpdate.rows.length > 0;
    }

    if (!telegramConnected && authenticatedCustomer && authenticatedCustomer.telegram_user_id) {
      await tx.query(
        `INSERT INTO telegram_connections (
           customer_id, order_id, telegram_chat_id, telegram_user_id,
           telegram_username, telegram_first_name, connection_status, linked_at, updated_at
         ) VALUES ($1, $2, $3, $3, $4, $5, 'connected', NOW(), NOW())
         ON CONFLICT (order_id) DO UPDATE SET
           customer_id = EXCLUDED.customer_id,
           telegram_chat_id = EXCLUDED.telegram_chat_id,
           telegram_user_id = EXCLUDED.telegram_user_id,
           telegram_username = EXCLUDED.telegram_username,
           telegram_first_name = EXCLUDED.telegram_first_name,
           connection_status = 'connected',
           updated_at = NOW()`,
        [
          customerId,
          order.id,
          Number(authenticatedCustomer.telegram_user_id),
          authenticatedCustomer.telegram_username || null,
          authenticatedCustomer.telegram_first_name || authenticatedCustomer.full_name || null,
        ]
      );
      telegramConnected = true;
    }

    return { order, items: lineItems, zone, telegramConnected };
  });

  // Push instant real-time SSE update to Admin Dashboard & Customer Account
  realtimeService.emitOrderEvent(created.order, 'order_created');

  // Step 4 & 5 AFTER PostgreSQL commit: send Admin Telegram notification & Customer confirmation card
  const [adminNotification, customerNotification] = await Promise.all([
    telegramService.notifyAdminNewOrder(created.order.id),
    created.telegramConnected
      ? telegramService.sendCustomerOrderCard(created.order.id, 'order_placed')
      : Promise.resolve({ skipped: true, reason: 'customer_not_connected' }),
  ]);

  return {
    order: created.order,
    items: created.items,
    delivery_zone: created.zone,
    tracking_url: telegramService.buildTrackingUrl(created.order),
    telegram_connected: created.telegramConnected,
    notifications: {
      admin: adminNotification,
      customer: customerNotification,
    },
  };
}

/**
 * Transition order status with strict state machine validation, stock restoration on cancel/reject,
 * audit logging, and two-way Telegram notifications.
 */
async function transitionOrderStatus({
  orderId,
  nextStatus,
  actorType = 'admin_web',
  actorId = null,
  actorName = 'Administrator',
  note = null,
  carrier = undefined,
  trackingReference = undefined,
  deliveryNotes = undefined,
  ipAddress = null,
}) {
  if (!isUuid(orderId)) {
    throw createAppError(400, 'Invalid order ID.');
  }

  const result = await withTransaction(async (tx) => {
    const orderRes = await tx.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
    if (orderRes.rows.length === 0) {
      throw createAppError(404, 'Order not found.');
    }

    const order = orderRes.rows[0];
    if (order.order_status === nextStatus) {
      return { order, unchanged: true };
    }

    if (!canTransitionOrderStatus(order.order_status, nextStatus)) {
      throw createAppError(
        400,
        `Invalid order status transition from "${order.order_status}" to "${nextStatus}".`
      );
    }

    // Restore stock if cancelling or rejecting an order whose stock has not yet been restored
    let stockRestored = order.stock_restored;
    if (['cancelled', 'rejected'].includes(nextStatus) && !order.stock_restored) {
      const itemsRes = await tx.query(
        `SELECT product_id, quantity FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL`,
        [orderId]
      );
      for (const item of itemsRes.rows) {
        await tx.query(
          `UPDATE inventory SET quantity = quantity + $1, updated_at = NOW() WHERE product_id = $2`,
          [item.quantity, item.product_id]
        );
      }
      stockRestored = true;
    }

    const updatedOrderRes = await tx.query(
      `UPDATE orders
       SET order_status = $1, stock_restored = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [nextStatus, stockRestored, orderId]
    );
    const updatedOrder = updatedOrderRes.rows[0];

    // Update shipment status & optional tracking metadata
    const shipmentStatus = mapOrderStatusToShipmentStatus(nextStatus);
    await tx.query(
      `UPDATE shipments
       SET shipment_status = $1::varchar,
           carrier = COALESCE($2::varchar, carrier),
           tracking_reference = COALESCE($3::varchar, tracking_reference),
           delivery_notes = COALESCE($4::text, delivery_notes),
           shipped_at = CASE WHEN $1::text = 'shipped' AND shipped_at IS NULL THEN NOW() ELSE shipped_at END,
           delivered_at = CASE WHEN $1::text = 'delivered' AND delivered_at IS NULL THEN NOW() ELSE delivered_at END,
           updated_at = NOW()
       WHERE order_id = $5`,
      [
        shipmentStatus,
        carrier !== undefined ? carrier : null,
        trackingReference !== undefined ? trackingReference : null,
        deliveryNotes !== undefined ? deliveryNotes : null,
        orderId,
      ]
    );

    // Status history
    await tx.query(
      `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by_type, changed_by_id, note)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, order.order_status, nextStatus, actorType, actorId ? String(actorId) : null, note]
    );

    // Immutable audit log
    await tx.query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, $3, $4, 'order', $5, $6, $7)`,
      [
        actorType,
        actorId ? String(actorId) : null,
        actorName,
        `order_status_${nextStatus}`,
        orderId,
        JSON.stringify({
          order_number: order.order_number,
          from: order.order_status,
          to: nextStatus,
          note,
          carrier,
          tracking_reference: trackingReference,
          delivery_notes: deliveryNotes,
        }),
        ipAddress,
      ]
    );

    return { order: updatedOrder, previousStatus: order.order_status, unchanged: false };
  });

  if (!result.unchanged) {
    // Push instant real-time SSE update to Admin Dashboard, Order Tracking page & Customer Account
    realtimeService.emitOrderEvent(result.order, 'order_updated', {
      previous_status: result.previousStatus,
      actor_name: actorName,
    });

    // Notify customer (edits existing card where possible) and update admin group card
    const [customerNotification] = await Promise.all([
      telegramService.notifyCustomerOrderUpdate(orderId, nextStatus),
      telegramService.refreshAdminOrderMessage(orderId, actorName),
    ]);
    result.customerNotification = customerNotification;
  }

  return result;
}

/**
 * Look up order securely by EITHER unguessable tracking_token OR exact (order_number + matching phone).
 * Returns privacy-protected customer data for public tracking page.
 */
async function trackOrderSecure({ trackingToken, orderNumber, phone }) {
  let orderRow = null;

  if (trackingToken && String(trackingToken).trim().length >= 16) {
    const res = await query(`SELECT * FROM orders WHERE tracking_token = $1 LIMIT 1`, [
      String(trackingToken).trim(),
    ]);
    if (res.rows.length > 0) orderRow = res.rows[0];
  } else if (orderNumber && phone) {
    const cleanOrderNum = String(orderNumber).trim().replace(/^#/, '').toUpperCase();
    const cleanPhone = normalizePhone(phone);
    if (!cleanOrderNum || cleanPhone.length < 8) {
      throw createAppError(400, 'Please enter both a valid order number and phone number.');
    }

    const res = await query(`SELECT * FROM orders WHERE UPPER(order_number) = $1 LIMIT 1`, [
      cleanOrderNum,
    ]);
    if (res.rows.length > 0) {
      const candidate = res.rows[0];
      if (normalizePhone(candidate.customer_phone) === cleanPhone) {
        orderRow = candidate;
      }
    }
  } else {
    throw createAppError(400, 'Provide a valid tracking link or both order number and phone number.');
  }

  if (!orderRow) {
    throw createAppError(404, 'Order not found. Please check your order number and phone number.');
  }

  const [itemsRes, historyRes, shipmentRes, connRes, paymentRes] = await Promise.all([
    query(
      `SELECT id, product_id, product_name, brand_name, product_image_url,
              unit_price, original_price, discount_amount, quantity, line_total
       FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderRow.id]
    ),
    query(
      `SELECT previous_status, new_status, note, created_at
       FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderRow.id]
    ),
    query(
      `SELECT carrier, tracking_reference, delivery_notes, shipment_status, shipped_at, delivered_at
       FROM shipments WHERE order_id = $1`,
      [orderRow.id]
    ),
    query(
      `SELECT connection_status, linked_at, telegram_username, telegram_first_name
       FROM telegram_connections WHERE order_id = $1 AND connection_status = 'connected' LIMIT 1`,
      [orderRow.id]
    ),
    query(
      `SELECT payment_method, amount, status, transaction_reference, verified_at, rejection_reason,
              (proof_storage_path IS NOT NULL) AS has_proof
       FROM payments WHERE order_id = $1`,
      [orderRow.id]
    ),
  ]);

  const { maskPhone, maskAddressForPublicTracking } = require('../utils/formatters');

  return {
    id: orderRow.id,
    order_number: orderRow.order_number,
    tracking_token: orderRow.tracking_token,
    customer_first_name: String(orderRow.customer_name || '').split(/\s+/)[0] || 'Valued Customer',
    customer_phone_masked: maskPhone(orderRow.customer_phone),
    delivery_area: maskAddressForPublicTracking(orderRow.delivery_address),
    subtotal: Number(orderRow.subtotal),
    delivery_fee: Number(orderRow.delivery_fee),
    discount: Number(orderRow.discount),
    total: Number(orderRow.total),
    payment_method: orderRow.payment_method,
    payment_status: orderRow.payment_status,
    order_status: orderRow.order_status,
    created_at: orderRow.created_at,
    updated_at: orderRow.updated_at,
    items: itemsRes.rows.map((i) => ({
      ...i,
      unit_price: Number(i.unit_price),
      original_price: Number(i.original_price),
      discount_amount: Number(i.discount_amount),
      line_total: Number(i.line_total),
    })),
    payment: paymentRes.rows[0] || null,
    shipment: shipmentRes.rows[0] || null,
    status_history: historyRes.rows,
    telegram_connected: connRes.rows.length > 0,
    telegram_connection: connRes.rows[0] || null,
  };
}

/**
 * Process Telegram admin inline button callbacks securely:
 * - Validates authorized admin Telegram ID
 * - Rejects duplicate callbacks via telegram_callback_logs unique constraint
 * - Validates callback payload format and state transitions
 */
async function handleTelegramAdminCallback(callbackQuery, paymentService) {
  const callbackId = String(callbackQuery?.id || '');
  const from = callbackQuery?.from || {};
  const fromId = from.id;
  const actorName = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || `TG:${fromId}`;
  const data = String(callbackQuery?.data || '').trim();

  if (!callbackId || !fromId) {
    return { ok: false, code: 'MALFORMED_CALLBACK' };
  }

  // 1. Strict admin authorization check
  const authorized = await telegramService.isAuthorizedTelegramAdmin(fromId);
  if (!authorized) {
    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details)
       VALUES ('admin_telegram', $1, $2, 'unauthorized_telegram_callback', 'telegram_callback', $3, $4)`,
      [String(fromId), actorName, callbackId, JSON.stringify({ data })]
    );
    if (telegramClient.isConfigured()) {
      await telegramClient.answerCallbackQuery(
        callbackId,
        'Unauthorized: Only shop administrators can manage orders.',
        true
      ).catch(() => {});
    }
    return { ok: false, code: 'UNAUTHORIZED_ADMIN' };
  }

  // 2. Parse callback payload strictly
  const parts = data.split(':');
  if (parts.length !== 3) {
    if (telegramClient.isConfigured()) {
      await telegramClient.answerCallbackQuery(callbackId, 'Invalid action format.', true).catch(() => {});
    }
    return { ok: false, code: 'INVALID_CALLBACK_DATA' };
  }

  const [domain, action, orderId] = parts;
  if (!isUuid(orderId)) {
    if (telegramClient.isConfigured()) {
      await telegramClient.answerCallbackQuery(callbackId, 'Invalid order reference.', true).catch(() => {});
    }
    return { ok: false, code: 'INVALID_ORDER_ID' };
  }

  // 3. Idempotency guard against duplicate Telegram webhook callbacks
  const dupCheck = await query(
    `INSERT INTO telegram_callback_logs (callback_query_id, order_id, telegram_user_id, action, result)
     VALUES ($1, $2, $3, $4, 'processing')
     ON CONFLICT (callback_query_id) DO NOTHING
     RETURNING id`,
    [callbackId, orderId, Number(fromId), `${domain}:${action}`]
  );

  if (dupCheck.rows.length === 0) {
    if (telegramClient.isConfigured()) {
      await telegramClient.answerCallbackQuery(callbackId, 'Action already processed.', false).catch(() => {});
    }
    return { ok: true, duplicate: true, code: 'DUPLICATE_CALLBACK' };
  }

  try {
    if (domain === 'order') {
      const validActions = ['confirmed', 'rejected', 'processing', 'shipped', 'delivered', 'cancelled'];
      if (!validActions.includes(action)) {
        throw createAppError(400, 'Unsupported order action.');
      }

      const res = await transitionOrderStatus({
        orderId,
        nextStatus: action,
        actorType: 'admin_telegram',
        actorId: String(fromId),
        actorName,
        note: `Updated via Telegram Admin Bot by ${actorName}`,
      });

      await query(
        `UPDATE telegram_callback_logs SET result = 'success' WHERE callback_query_id = $1`,
        [callbackId]
      );

      if (telegramClient.isConfigured()) {
        await telegramClient.answerCallbackQuery(
          callbackId,
          `Order #${res.order.order_number} marked as ${ORDER_STATUS_LABELS[action] || action}.`,
          false
        ).catch(() => {});
      }

      return { ok: true, domain: 'order', action, order: res.order };
    }

    if (domain === 'payment') {
      if (!['verified', 'rejected', 'paid'].includes(action)) {
        throw createAppError(400, 'Unsupported payment action.');
      }

      const res = await paymentService.reviewPayment({
        orderId,
        status: action,
        actorType: 'admin_telegram',
        actorId: String(fromId),
        actorName,
        note: `Payment ${action} via Telegram Admin Bot by ${actorName}`,
      });

      await query(
        `UPDATE telegram_callback_logs SET result = 'success' WHERE callback_query_id = $1`,
        [callbackId]
      );

      if (telegramClient.isConfigured()) {
        await telegramClient.answerCallbackQuery(
          callbackId,
          `Payment for #${res.order.order_number} marked as ${action}.`,
          false
        ).catch(() => {});
      }

      return { ok: true, domain: 'payment', action, order: res.order };
    }

    throw createAppError(400, 'Unsupported callback domain.');
  } catch (err) {
    await query(
      `UPDATE telegram_callback_logs SET result = $1 WHERE callback_query_id = $2`,
      [`error:${err.message}`.slice(0, 60), callbackId]
    );
    if (telegramClient.isConfigured()) {
      await telegramClient.answerCallbackQuery(callbackId, err.message || 'Action failed.', true).catch(() => {});
    }
    return { ok: false, code: 'ACTION_REJECTED', error: err.message };
  }
}

module.exports = {
  createAppError,
  computeDeliveryFee,
  createGuestOrder,
  transitionOrderStatus,
  trackOrderSecure,
  handleTelegramAdminCallback,
};
