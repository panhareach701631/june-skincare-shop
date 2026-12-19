const { withTransaction } = require('../config/db');
const storageService = require('./storageService');
const telegramService = require('./telegramService');
const realtimeService = require('./realtimeService');
const { createAppError } = require('./orderService');
const { isUuid } = require('../utils/validators');

/**
 * Guest uploads KHQR payment proof + transaction reference using their order's secure tracking_token.
 * IMPORTANT: Never auto-verifies payment! Sets status to 'submitted' for manual admin review.
 */
async function submitKhqrProof({ orderId, trackingToken, file, transactionReference }) {
  if (!isUuid(orderId)) {
    throw createAppError(400, 'Invalid order ID.');
  }
  if (!trackingToken) {
    throw createAppError(403, 'Valid order tracking token is required to upload payment proof.');
  }
  if (!file) {
    throw createAppError(400, 'Please upload a payment receipt image.');
  }

  const cleanRef = transactionReference ? String(transactionReference).trim().slice(0, 120) : '';
  if (cleanRef.length < 3) {
    throw createAppError(400, 'Please enter a valid KHQR transaction reference (at least 3 characters).');
  }

  const updated = await withTransaction(async (tx) => {
    const orderRes = await tx.query(
      `SELECT * FROM orders WHERE id = $1 AND tracking_token = $2 FOR UPDATE`,
      [orderId, trackingToken]
    );
    if (orderRes.rows.length === 0) {
      throw createAppError(403, 'Order not found or invalid tracking token.');
    }

    const order = orderRes.rows[0];
    if (order.payment_method !== 'KHQR') {
      throw createAppError(400, 'Payment proof upload is only applicable for KHQR orders.');
    }
    if (['verified', 'paid'].includes(order.payment_status)) {
      throw createAppError(400, 'This order payment has already been verified.');
    }
    if (['cancelled', 'rejected'].includes(order.order_status)) {
      throw createAppError(400, 'Cannot submit payment proof for a cancelled or rejected order.');
    }

    const uploaded = await storageService.uploadPaymentProof(file, order.order_number);

    await tx.query(
      `UPDATE payments
       SET status = 'submitted',
           transaction_reference = $1,
           proof_image_url = $2,
           proof_storage_path = $3,
           rejection_reason = NULL,
           updated_at = NOW()
       WHERE order_id = $4`,
      [cleanRef, uploaded.url, uploaded.storagePath, order.id]
    );

    await tx.query(
      `UPDATE orders SET payment_status = 'submitted', updated_at = NOW() WHERE id = $1`,
      [order.id]
    );

    return { order, storagePath: uploaded.storagePath };
  });

  // Push instant real-time SSE update to Admin Payments/Orders & Customer Order Tracking
  realtimeService.emitOrderEvent(
    { ...updated.order, payment_status: 'submitted' },
    'payment_submitted',
    { transaction_reference: cleanRef }
  );

  // Notify admin group to manually review the KHQR proof against merchant bank account
  const adminNotification = await telegramService.notifyAdminPaymentProofSubmitted(
    updated.order.id,
    cleanRef
  );

  return {
    order_id: updated.order.id,
    order_number: updated.order.order_number,
    payment_status: 'submitted',
    transaction_reference: cleanRef,
    message: 'Payment proof uploaded. Our team will manually verify your transfer and notify you.',
    admin_notification: adminNotification,
  };
}

/**
 * Admin manually reviews a payment (KHQR verify/reject or COD mark paid).
 * Updates PostgreSQL, writes audit log, refreshes admin card, and notifies customer on Telegram.
 */
async function reviewPayment({
  orderId,
  status,
  actorType = 'admin_web',
  actorId = null,
  actorName = 'Administrator',
  note = null,
  rejectionReason = null,
  transactionReference = undefined,
  autoConfirmOrder = false,
  ipAddress = null,
}) {
  if (!isUuid(orderId)) {
    throw createAppError(400, 'Invalid order ID.');
  }

  const allowedStatuses = ['verified', 'paid', 'rejected', 'pending', 'refunded'];
  if (!allowedStatuses.includes(status)) {
    throw createAppError(400, `Unsupported payment status: ${status}`);
  }

  const result = await withTransaction(async (tx) => {
    const orderRes = await tx.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
    if (orderRes.rows.length === 0) {
      throw createAppError(404, 'Order not found.');
    }
    const order = orderRes.rows[0];

    let payRes = await tx.query(`SELECT * FROM payments WHERE order_id = $1 FOR UPDATE`, [orderId]);
    if (payRes.rows.length === 0) {
      // Support starting a fresh payment cycle for an order whose historical payment record was cleared
      payRes = await tx.query(
        `INSERT INTO payments (order_id, payment_method, amount, status)
         VALUES ($1, $2, $3, 'pending')
         RETURNING *`,
        [order.id, order.payment_method, order.total]
      );
    }
    const payment = payRes.rows[0];

    const verifiedByUuid = isUuid(actorId) ? actorId : null;
    const isApproved = ['verified', 'paid'].includes(status);
    const cleanRef =
      transactionReference !== undefined && String(transactionReference).trim() !== ''
        ? String(transactionReference).trim().slice(0, 120)
        : null;

    await tx.query(
      `UPDATE payments
       SET status = $1::varchar,
           verified_by = COALESCE($2::uuid, verified_by),
           verified_at = CASE WHEN $3::boolean THEN NOW() ELSE verified_at END,
           rejection_reason = $4::text,
           notes = COALESCE($5::text, notes),
           transaction_reference = COALESCE($6::varchar, transaction_reference),
           updated_at = NOW()
       WHERE order_id = $7`,
      [
        status,
        verifiedByUuid,
        isApproved,
        status === 'rejected' ? (rejectionReason || note || 'Payment could not be verified.') : null,
        note,
        cleanRef,
        orderId,
      ]
    );

    const shouldConfirmOrder = Boolean(autoConfirmOrder && isApproved && order.order_status === 'pending');

    const updatedOrderRes = await tx.query(
      `UPDATE orders
       SET payment_status = $1::varchar,
           order_status = CASE WHEN $2::boolean THEN 'confirmed' ELSE order_status END,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [status, shouldConfirmOrder, orderId]
    );

    if (shouldConfirmOrder) {
      await tx.query(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by_type, changed_by_id, note)
         VALUES ($1, 'pending', 'confirmed', $2, $3, 'Automatically confirmed upon payment verification')`,
        [orderId, actorType, actorId ? String(actorId) : null]
      );
    }

    await tx.query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, $3, $4, 'payment', $5, $6, $7)`,
      [
        actorType,
        actorId ? String(actorId) : null,
        actorName,
        `payment_${status}`,
        payment.id,
        JSON.stringify({
          order_id: orderId,
          order_number: order.order_number,
          previous_status: payment.status,
          new_status: status,
          transaction_reference: cleanRef || payment.transaction_reference || null,
          auto_confirmed_order: shouldConfirmOrder,
          note,
          rejection_reason: rejectionReason,
        }),
        ipAddress,
      ]
    );

    return { order: updatedOrderRes.rows[0], previousStatus: payment.status, autoConfirmed: shouldConfirmOrder };
  });

  // Push instant real-time SSE update to Admin & Customer Tracking/Account
  realtimeService.emitOrderEvent(result.order, 'payment_updated', {
    previous_payment_status: result.previousStatus,
    auto_confirmed: result.autoConfirmed,
  });

  // Notify customer through Telegram & refresh admin message
  const eventMap = {
    verified: 'payment_verified',
    paid: 'payment_paid',
    rejected: 'payment_rejected',
  };
  const eventType = eventMap[status];

  let customerNotification = null;
  if (eventType) {
    customerNotification = await telegramService.notifyCustomerOrderUpdate(orderId, eventType);
  }
  await telegramService.refreshAdminOrderMessage(orderId, actorName);

  return {
    order: result.order,
    customerNotification,
  };
}

module.exports = {
  submitKhqrProof,
  reviewPayment,
};
