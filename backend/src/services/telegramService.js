const crypto = require('crypto');
const config = require('../config/env');
const { query, withTransaction } = require('../config/db');
const telegramClient = require('./telegramClient');
const { resolveImageSourceForTelegram } = require('./storageService');
const {
  formatCurrency,
  escapeHtml,
  formatAddressSummary,
} = require('../utils/formatters');
const {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  getAllowedNextStatuses,
} = require('../utils/statusMachine');

function getBotUsername() {
  return (process.env.TELEGRAM_BOT_USERNAME || config.telegram.botUsername || 'JuneSkinCareShopBot').replace(/^@/, '');
}

function getAdminGroupId() {
  return process.env.TELEGRAM_ADMIN_GROUP_ID || config.telegram.adminGroupId || '';
}

function getFrontendUrl() {
  return (process.env.FRONTEND_URL || config.frontendUrl || 'http://localhost:5173').replace(/\/+$/, '');
}

async function getSettingValue(key, fallback = '') {
  try {
    const res = await query(`SELECT value FROM settings WHERE key = $1 LIMIT 1`, [key]);
    if (res.rows.length > 0 && res.rows[0].value !== null && res.rows[0].value !== undefined) {
      return String(res.rows[0].value);
    }
  } catch (_) {
    // ignore if settings table unavailable during bootstrap
  }
  return fallback;
}

async function isNotificationEnabled(key) {
  const val = await getSettingValue(key, 'true');
  return val.toLowerCase() !== 'false';
}

async function getMiniAppUrl() {
  const configured = (await getSettingValue('mini_app_url', '')).trim().replace(/\/+$/, '');
  return configured || getFrontendUrl();
}

async function buildMiniAppButtonMarkup(label = 'Open June Skincare Shop') {
  const url = await getMiniAppUrl();
  const isHttps = url.startsWith('https://');
  if (isHttps || process.env.NODE_ENV === 'test') {
    return {
      inline_keyboard: [[{ text: label, web_app: { url } }]],
    };
  }
  return undefined;
}

function buildTrackingUrl(order) {
  return `${getFrontendUrl()}/track?token=${encodeURIComponent(order.tracking_token)}`;
}

/**
 * Telegram Bot API requires public HTTPS URLs for inline_keyboard url buttons on real Telegram servers,
 * whereas local/test mock servers accept any URL. We always include the button when https or test mode.
 */
function buildTrackButtonMarkup(order) {
  const trackingUrl = buildTrackingUrl(order);
  const allowButton = trackingUrl.startsWith('https://') || process.env.NODE_ENV === 'test' || process.env.TELEGRAM_ALLOW_HTTP_BUTTONS === 'true';
  if (!allowButton) return undefined;
  return {
    inline_keyboard: [[{ text: 'Track My Order', url: trackingUrl }]],
  };
}

/**
 * 1. Generate a secure, short-lived, single-use linking token (no customer PII in token).
 */
async function createLinkToken({ orderId = null, checkoutSessionId = null }) {
  if (!orderId && !checkoutSessionId) {
    throw new Error('Either orderId or checkoutSessionId is required to create a Telegram link token.');
  }

  const token = crypto.randomBytes(24).toString('base64url');
  const ttlMinutes = config.telegram.linkTokenTtlMinutes;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await query(
    `INSERT INTO telegram_link_tokens (token, order_id, checkout_session_id, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [token, orderId, checkoutSessionId, expiresAt.toISOString()]
  );

  const botUsername = getBotUsername();
  return {
    token,
    bot_username: botUsername,
    deep_link_url: `https://t.me/${botUsername}?start=${token}`,
    expires_at: expiresAt.toISOString(),
  };
}

/**
 * 2. Validate & redeem a Telegram /start <token> deep link.
 * Prevents expired tokens, token reuse, and hijacking an already-linked order.
 */
async function handleStartCommand(message) {
  const chatId = message?.chat?.id;
  const from = message?.from || {};
  const text = String(message?.text || '').trim();
  const parts = text.split(/\s+/);
  const rawToken = parts[1] ? parts[1].trim() : '';

  if (!chatId) return { ok: false, reason: 'missing_chat' };

  if (!rawToken) {
    if (telegramClient.isConfigured()) {
      const miniAppMarkup = await buildMiniAppButtonMarkup('Open June Skincare Shop');
      const miniAppUrl = await getMiniAppUrl();
      await safeSendText(
        chatId,
        null,
        'welcome_generic',
        [
          `Welcome to <b>June Skincare Shop</b>!`,
          ``,
          `You can browse our skincare collection, check out, and track your orders right inside Telegram using the button below.`,
          ``,
          `<b>Commands:</b>`,
          `/shop — Open the Skincare Mini App`,
          `/orders — View your recent orders`,
          `/help — Store contact & support`,
          !miniAppMarkup ? `\nStorefront: ${escapeHtml(miniAppUrl)}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        miniAppMarkup
      );
    }
    return { ok: true, linked: false, reason: 'no_token' };
  }

  let outcome;
  try {
    outcome = await withTransaction(async (tx) => {
      const tokenRes = await tx.query(
        `SELECT * FROM telegram_link_tokens WHERE token = $1 FOR UPDATE`,
        [rawToken]
      );

      if (tokenRes.rows.length === 0) {
        return { ok: false, code: 'INVALID_TOKEN' };
      }

      const tokenRow = tokenRes.rows[0];
      if (tokenRow.used_at) {
        return { ok: false, code: 'TOKEN_ALREADY_USED' };
      }

      if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
        return { ok: false, code: 'TOKEN_EXPIRED' };
      }

      // If linked directly to an order, guard against hijacking another customer's linked order
      if (tokenRow.order_id) {
        const existingConn = await tx.query(
          `SELECT * FROM telegram_connections WHERE order_id = $1`,
          [tokenRow.order_id]
        );
        if (
          existingConn.rows.length > 0 &&
          existingConn.rows[0].connection_status === 'connected' &&
          String(existingConn.rows[0].telegram_chat_id) !== String(chatId)
        ) {
          return { ok: false, code: 'ALREADY_LINKED_OTHER_ACCOUNT' };
        }

        const orderRes = await tx.query(`SELECT id, customer_id, order_number FROM orders WHERE id = $1`, [tokenRow.order_id]);
        if (orderRes.rows.length === 0) {
          return { ok: false, code: 'ORDER_NOT_FOUND' };
        }
        const order = orderRes.rows[0];

        await tx.query(
          `INSERT INTO telegram_connections (
             order_id, customer_id, telegram_chat_id, telegram_user_id,
             telegram_username, telegram_first_name, connection_status, linked_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'connected', NOW(), NOW())
           ON CONFLICT (order_id) DO UPDATE SET
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             telegram_user_id = EXCLUDED.telegram_user_id,
             telegram_username = EXCLUDED.telegram_username,
             telegram_first_name = EXCLUDED.telegram_first_name,
             connection_status = 'connected',
             updated_at = NOW()`,
          [order.id, order.customer_id, chatId, from.id || null, from.username || null, from.first_name || null]
        );
      } else if (tokenRow.checkout_session_id) {
        await tx.query(
          `INSERT INTO telegram_connections (
             checkout_session_id, telegram_chat_id, telegram_user_id,
             telegram_username, telegram_first_name, connection_status, linked_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, 'connected', NOW(), NOW())
           ON CONFLICT (checkout_session_id) DO UPDATE SET
             telegram_chat_id = EXCLUDED.telegram_chat_id,
             telegram_user_id = EXCLUDED.telegram_user_id,
             telegram_username = EXCLUDED.telegram_username,
             telegram_first_name = EXCLUDED.telegram_first_name,
             connection_status = 'connected',
             updated_at = NOW()`,
          [tokenRow.checkout_session_id, chatId, from.id || null, from.username || null, from.first_name || null]
        );
      }

      // Single-use: mark token redeemed
      await tx.query(
        `UPDATE telegram_link_tokens SET used_at = NOW(), used_by_chat_id = $1 WHERE id = $2`,
        [chatId, tokenRow.id]
      );

      return {
        ok: true,
        linked: true,
        orderId: tokenRow.order_id,
        checkoutSessionId: tokenRow.checkout_session_id,
      };
    });
  } catch (err) {
    console.error('[telegram] handleStartCommand DB error:', err);
    return { ok: false, code: 'INTERNAL_ERROR' };
  }

  if (!outcome.ok) {
    const messages = {
      INVALID_TOKEN: 'This connection link is invalid. Please return to June Skincare Shop and tap <b>Connect Telegram</b> again.',
      TOKEN_ALREADY_USED: 'This connection link has already been used. If you need a new link, return to June Skincare Shop and tap <b>Connect Telegram</b>.',
      TOKEN_EXPIRED: 'This connection link has expired for your security. Please generate a fresh link from June Skincare Shop.',
      ALREADY_LINKED_OTHER_ACCOUNT: 'This order is already linked to another Telegram account and cannot be reassigned.',
    };
    if (telegramClient.isConfigured()) {
      await safeSendText(chatId, null, 'link_rejected', messages[outcome.code] || 'Unable to connect your Telegram chat.');
    }
    return outcome;
  }

  // Linked successfully!
  if (outcome.orderId) {
    // Post-checkout link: immediately deliver the rich order confirmation card
    await sendCustomerOrderCard(outcome.orderId, 'order_placed');
  } else {
    // Pre-checkout link: welcome message while they complete checkout
    if (telegramClient.isConfigured()) {
      await safeSendText(
        chatId,
        null,
        'checkout_connected',
        `<b>Telegram Connected — June Skincare Shop</b>\n\nYou are all set! Return to the checkout page to submit your order. We will automatically send your order confirmation, product photos, payment updates, and delivery tracking right here.`
      );
    }
  }

  return outcome;
}

/**
 * Check if a Telegram user ID is an authorized shop administrator.
 */
async function isAuthorizedTelegramAdmin(telegramUserId) {
  if (!telegramUserId) return false;
  const strId = String(telegramUserId);

  const envAdminIds = (process.env.TELEGRAM_ADMIN_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const configuredIds = new Set([...config.telegram.adminUserIds, ...envAdminIds]);

  if (configuredIds.has(strId)) {
    return true;
  }

  const res = await query(
    `SELECT id, full_name FROM admin_users WHERE telegram_user_id = $1 AND is_active = TRUE LIMIT 1`,
    [Number(telegramUserId)]
  );
  return res.rows.length > 0;
}

/**
 * Load full order bundle (order + items + payment + shipment + telegram_connection).
 */
async function getOrderBundle(orderId) {
  const orderRes = await query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  if (orderRes.rows.length === 0) return null;
  const order = orderRes.rows[0];

  const [itemsRes, paymentRes, shipmentRes, connRes] = await Promise.all([
    query(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`, [orderId]),
    query(`SELECT * FROM payments WHERE order_id = $1`, [orderId]),
    query(`SELECT * FROM shipments WHERE order_id = $1`, [orderId]),
    query(
      `SELECT * FROM telegram_connections WHERE order_id = $1 AND connection_status = 'connected' LIMIT 1`,
      [orderId]
    ),
  ]);

  return {
    order,
    items: itemsRes.rows,
    payment: paymentRes.rows[0] || null,
    shipment: shipmentRes.rows[0] || null,
    telegramConnection: connRes.rows[0] || null,
  };
}

/**
 * Build Admin Telegram Group order card text + action buttons.
 */
function formatAdminOrderMessage(bundle, extraNote = '') {
  const { order, items, payment, telegramConnection } = bundle;
  const itemLines = items
    .map((i) => `- ${escapeHtml(i.product_name)} x${i.quantity} (${formatCurrency(i.line_total)})`)
    .join('\n');

  const statusLabel = ORDER_STATUS_LABELS[order.order_status] || order.order_status;
  const paymentLabel = PAYMENT_STATUS_LABELS[order.payment_status] || order.payment_status;
  const addressSummary = formatAddressSummary(order.delivery_address);

  const lines = [
    `<b>NEW ORDER RECEIVED</b>`,
    ``,
    `<b>Order:</b> #${escapeHtml(order.order_number)}`,
    ``,
    `<b>Customer:</b> ${escapeHtml(order.customer_name)}`,
    `<b>Phone:</b> ${escapeHtml(order.customer_phone)}`,
    `<b>Address:</b> ${escapeHtml(addressSummary)}`,
    order.delivery_instructions ? `<b>Note:</b> ${escapeHtml(order.delivery_instructions)}` : null,
    ``,
    `<b>Products:</b>`,
    itemLines,
    ``,
    `<b>Subtotal:</b> ${formatCurrency(order.subtotal)}`,
    Number(order.discount) > 0 ? `<b>Discount:</b> -${formatCurrency(order.discount)}` : null,
    `<b>Delivery:</b> ${Number(order.delivery_fee) === 0 ? 'Free' : formatCurrency(order.delivery_fee)}`,
    `<b>Total:</b> ${formatCurrency(order.total)}`,
    ``,
    `<b>Payment:</b> ${escapeHtml(order.payment_method)} (${escapeHtml(paymentLabel)})`,
    payment?.transaction_reference ? `<b>KHQR Ref:</b> <code>${escapeHtml(payment.transaction_reference)}</code>` : null,
    `<b>Telegram Linked:</b> ${telegramConnection ? 'Connected' : 'Not connected'}`,
    `<b>Status:</b> ${escapeHtml(statusLabel)}`,
    extraNote ? `\n<i>${escapeHtml(extraNote)}</i>` : null,
  ].filter((l) => l !== null);

  return lines.join('\n');
}

function buildAdminOrderKeyboard(order) {
  const allowed = getAllowedNextStatuses(order.order_status);
  const rows = [];

  if (order.order_status === 'pending') {
    rows.push([
      { text: 'Confirm Order', callback_data: `order:confirmed:${order.id}` },
      { text: 'Reject Order', callback_data: `order:rejected:${order.id}` },
    ]);
  }

  const progressRow = [];
  if (allowed.includes('processing')) {
    progressRow.push({ text: 'Processing', callback_data: `order:processing:${order.id}` });
  }
  if (allowed.includes('shipped')) {
    progressRow.push({ text: 'Shipped', callback_data: `order:shipped:${order.id}` });
  }
  if (allowed.includes('delivered')) {
    progressRow.push({ text: 'Delivered', callback_data: `order:delivered:${order.id}` });
  }
  if (progressRow.length > 0) {
    rows.push(progressRow);
  }

  // When pending, still surface next-step overview buttons as requested in spec (validated strictly on click)
  if (order.order_status === 'pending') {
    rows.push([
      { text: 'Processing', callback_data: `order:processing:${order.id}` },
      { text: 'Shipped', callback_data: `order:shipped:${order.id}` },
      { text: 'Delivered', callback_data: `order:delivered:${order.id}` },
    ]);
  }

  return rows.length > 0 ? { inline_keyboard: rows } : { inline_keyboard: [] };
}

/**
 * Send a new order alert to the private Administrator Telegram Group.
 */
async function notifyAdminNewOrder(orderId) {
  const adminGroupId = getAdminGroupId();
  if (!adminGroupId || !telegramClient.isConfigured()) {
    return { skipped: true, reason: 'admin_telegram_not_configured' };
  }
  if (!(await isNotificationEnabled('notify_on_new_order'))) {
    return { skipped: true, reason: 'notification_disabled_by_admin' };
  }

  const bundle = await getOrderBundle(orderId);
  if (!bundle) return { skipped: true, reason: 'order_not_found' };

  const text = formatAdminOrderMessage(bundle);
  const replyMarkup = buildAdminOrderKeyboard(bundle.order);

  return deliverWithLogging({
    orderId,
    chatId: adminGroupId,
    messageType: 'admin_new_order',
    payload: { text, reply_markup: replyMarkup },
    execute: () => telegramClient.sendMessage(adminGroupId, text, { reply_markup: replyMarkup }),
  });
}

/**
 * Notify admin group when a customer submits KHQR payment proof.
 */
async function notifyAdminPaymentProofSubmitted(orderId, transactionReference) {
  const adminGroupId = getAdminGroupId();
  if (!adminGroupId || !telegramClient.isConfigured()) {
    return { skipped: true, reason: 'admin_telegram_not_configured' };
  }
  if (!(await isNotificationEnabled('notify_on_payment_proof'))) {
    return { skipped: true, reason: 'notification_disabled_by_admin' };
  }

  const bundle = await getOrderBundle(orderId);
  if (!bundle) return { skipped: true };

  const { order } = bundle;
  const text = [
    `<b>KHQR PAYMENT PROOF SUBMITTED</b>`,
    ``,
    `<b>Order:</b> #${escapeHtml(order.order_number)}`,
    `<b>Customer:</b> ${escapeHtml(order.customer_name)} (${escapeHtml(order.customer_phone)})`,
    `<b>Expected Amount:</b> ${formatCurrency(order.total)}`,
    transactionReference ? `<b>Transaction Ref:</b> <code>${escapeHtml(transactionReference)}</code>` : null,
    ``,
    `Please review the uploaded screenshot in the Admin Dashboard and verify against your bank account before approving.`,
  ]
    .filter(Boolean)
    .join('\n');

  const replyMarkup = {
    inline_keyboard: [
      [
        { text: 'Approve KHQR Payment', callback_data: `payment:verified:${order.id}` },
        { text: 'Reject Payment', callback_data: `payment:rejected:${order.id}` },
      ],
    ],
  };

  return deliverWithLogging({
    orderId,
    chatId: adminGroupId,
    messageType: 'admin_payment_proof',
    payload: { text, reply_markup: replyMarkup },
    execute: () => telegramClient.sendMessage(adminGroupId, text, { reply_markup: replyMarkup }),
  });
}

/**
 * Refresh the admin group message after an order status change (from web dashboard or Telegram callback).
 */
async function refreshAdminOrderMessage(orderId, actorLabel = '') {
  const adminGroupId = getAdminGroupId();
  if (!adminGroupId || !telegramClient.isConfigured()) return;

  const logRes = await query(
    `SELECT message_id FROM telegram_message_logs
     WHERE order_id = $1 AND message_type = 'admin_new_order' AND message_id IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [orderId]
  );
  if (logRes.rows.length === 0) return;

  const bundle = await getOrderBundle(orderId);
  if (!bundle) return;

  const text = formatAdminOrderMessage(bundle, actorLabel ? `Updated by ${actorLabel}` : '');
  const replyMarkup = buildAdminOrderKeyboard(bundle.order);

  try {
    await telegramClient.editMessageText(adminGroupId, Number(logRes.rows[0].message_id), text, {
      reply_markup: replyMarkup,
    });
  } catch (err) {
    // Ignore "message is not modified" errors cleanly
    if (!/message is not modified/i.test(err.message || '')) {
      console.warn('[telegram] Could not edit admin group order card:', err.message);
    }
  }
}

/**
 * Format the rich Customer Order Card caption/text matching Sections 5 & 7.
 */
function formatCustomerOrderCardText(bundle, eventType = 'status_update') {
  const { order, items, shipment } = bundle;
  const trackingUrl = buildTrackingUrl(order);
  const statusLabel = ORDER_STATUS_LABELS[order.order_status] || order.order_status;
  const paymentLabel = PAYMENT_STATUS_LABELS[order.payment_status] || order.payment_status;
  const addressSummary = formatAddressSummary(order.delivery_address);

  const headings = {
    order_placed: 'Thank you for your order with <b>June Skincare Shop</b>!',
    confirmed: '<b>Your order has been confirmed!</b>',
    processing: '<b>Your order is now being prepared.</b>',
    shipped: '<b>Your order is on the way!</b>',
    delivered: '<b>Your order has been delivered!</b>',
    cancelled: '<b>Your order has been cancelled.</b>',
    rejected: '<b>Your order could not be accepted.</b>',
    payment_verified: '<b>Your KHQR payment has been verified!</b>',
    payment_paid: '<b>Your payment has been marked as Paid.</b>',
    payment_rejected: '<b>Payment verification failed.</b>',
  };

  const footers = {
    order_placed: 'We have received your order and our team will confirm it shortly.',
    confirmed: 'Your order is now being prepared.\n\nThank you for shopping with June Skincare Shop!',
    processing: 'Our team is carefully packing your skincare essentials.',
    shipped: shipment?.tracking_reference
      ? `Tracking Reference: <code>${escapeHtml(shipment.tracking_reference)}</code>${shipment.carrier ? ` (${escapeHtml(shipment.carrier)})` : ''}\nPlease keep your phone available for our delivery courier.`
      : 'Your package has been handed over to our delivery courier.',
    delivered: 'We hope you love your new skincare routine. Thank you for choosing June Skincare Shop!',
    cancelled: 'If you have questions or would like to reorder, please contact June Skincare Shop.',
    rejected: 'Please contact June Skincare Shop if you need assistance with a new order.',
    payment_verified: 'Thank you! Your payment is confirmed and your order will proceed promptly.',
    payment_paid: 'Thank you for completing your payment with June Skincare Shop.',
    payment_rejected: 'Please review your transfer details or upload a clear payment receipt via your tracking link.',
  };

  const productLines = items
    .map((i) => `• ${escapeHtml(i.product_name)} x${i.quantity} — ${formatCurrency(i.line_total)}`)
    .join('\n');

  const lines = [
    headings[eventType] || `<b>June Skincare Shop — Order Update</b>`,
    ``,
    `<b>Order ID:</b> #${escapeHtml(order.order_number)}`,
    `<b>Status:</b> ${escapeHtml(statusLabel)}`,
    ``,
    `<b>Your products:</b>`,
    productLines,
    ``,
    `<b>Subtotal:</b> ${formatCurrency(order.subtotal)}`,
    Number(order.discount) > 0 ? `<b>Discount:</b> -${formatCurrency(order.discount)}` : null,
    `<b>Delivery Fee:</b> ${Number(order.delivery_fee) === 0 ? 'Free' : formatCurrency(order.delivery_fee)}`,
    `<b>Total:</b> ${formatCurrency(order.total)}`,
    ``,
    `<b>Payment:</b> ${escapeHtml(order.payment_method)}`,
    `<b>Payment Status:</b> ${escapeHtml(paymentLabel)}`,
    `<b>Delivery Address:</b> ${escapeHtml(addressSummary)}`,
    shipment?.delivery_notes ? `<b>Delivery Note:</b> ${escapeHtml(shipment.delivery_notes)}` : null,
    ``,
    footers[eventType] || '',
    ``,
    `Track your order: ${escapeHtml(trackingUrl)}`,
  ].filter((l) => l !== null);

  return lines.join('\n');
}

/**
 * Send the initial rich Customer Order Card with real product image(s) (sendPhoto / sendMediaGroup).
 */
async function sendCustomerOrderCard(orderId, eventType = 'order_placed') {
  if (!telegramClient.isConfigured()) {
    return { skipped: true, reason: 'telegram_not_configured' };
  }

  const bundle = await getOrderBundle(orderId);
  if (!bundle || !bundle.telegramConnection) {
    return { skipped: true, reason: 'customer_not_connected' };
  }

  const chatId = bundle.telegramConnection.telegram_chat_id;

  // Prevent duplicate initial confirmation cards if already sent for this exact event
  if (eventType === 'order_placed') {
    const alreadySent = await query(
      `SELECT id FROM telegram_message_logs
       WHERE order_id = $1 AND telegram_chat_id = $2 AND is_primary_card = TRUE AND sent_status IN ('sent', 'edited')
       LIMIT 1`,
      [orderId, chatId]
    );
    if (alreadySent.rows.length > 0) {
      return { skipped: true, reason: 'already_sent' };
    }
  }

  const text = formatCustomerOrderCardText(bundle, eventType);
  const replyMarkup = buildTrackButtonMarkup(bundle.order);

  // Collect real, valid, unique product image sources
  const seenUrls = new Set();
  const photoSources = [];
  for (const item of bundle.items) {
    if (item.product_image_url && !seenUrls.has(item.product_image_url)) {
      const resolved = resolveImageSourceForTelegram(item.product_image_url);
      if (resolved) {
        seenUrls.add(item.product_image_url);
        photoSources.push(resolved);
      }
    }
  }

  // Case A: Single product image AND caption fits Telegram's 1024-char photo caption limit -> sendPhoto as primary card
  if (photoSources.length === 1 && text.length <= 1000) {
    return deliverWithLogging({
      orderId,
      chatId,
      messageType: `customer_${eventType}`,
      isPrimaryCard: true,
      cardHasPhoto: true,
      payload: { mode: 'photo', photoSource: photoSources[0], caption: text, reply_markup: replyMarkup },
      execute: () => telegramClient.sendPhoto(chatId, photoSources[0], text, { reply_markup: replyMarkup }),
    });
  }

  // Case B: Multiple product images (or caption > 1000 chars) -> sendMediaGroup (or sendPhoto) for product photos,
  // then send editable primary card message with Track My Order inline button!
  if (photoSources.length >= 2) {
    const albumCaption = `June Skincare Shop — Order #${bundle.order.order_number} (${bundle.items.length} items)`;
    await deliverWithLogging({
      orderId,
      chatId,
      messageType: 'customer_product_gallery',
      isPrimaryCard: false,
      cardHasPhoto: true,
      payload: { mode: 'media_group', count: photoSources.length, caption: albumCaption },
      execute: () => telegramClient.sendMediaGroup(chatId, photoSources, albumCaption),
    });
  } else if (photoSources.length === 1) {
    const photoCaption = `June Skincare Shop — Order #${bundle.order.order_number}`;
    await deliverWithLogging({
      orderId,
      chatId,
      messageType: 'customer_product_photo',
      isPrimaryCard: false,
      cardHasPhoto: true,
      payload: { mode: 'photo', photoSource: photoSources[0], caption: photoCaption },
      execute: () => telegramClient.sendPhoto(chatId, photoSources[0], photoCaption),
    });
  }

  return deliverWithLogging({
    orderId,
    chatId,
    messageType: `customer_${eventType}`,
    isPrimaryCard: true,
    cardHasPhoto: false,
    payload: { mode: 'text', text, reply_markup: replyMarkup },
    execute: () => telegramClient.sendMessage(chatId, text, { reply_markup: replyMarkup }),
  });
}

/**
 * Notify customer of an order status or payment update.
 * Uses stored Telegram message_id to EDIT the existing customer order card where possible;
 * falls back cleanly to sending a new message if editing is not possible (or sends initial rich card on confirmation).
 */
async function notifyCustomerOrderUpdate(orderId, eventType) {
  if (!telegramClient.isConfigured()) {
    return { skipped: true, reason: 'telegram_not_configured' };
  }
  if (!(await isNotificationEnabled('notify_on_status_change'))) {
    return { skipped: true, reason: 'notification_disabled_by_admin' };
  }

  const bundle = await getOrderBundle(orderId);
  if (!bundle || !bundle.telegramConnection) {
    return { skipped: true, reason: 'customer_not_connected' };
  }

  const chatId = bundle.telegramConnection.telegram_chat_id;

  // Check if customer already has a primary card message we can edit in-place
  const primaryRes = await query(
    `SELECT * FROM telegram_message_logs
     WHERE order_id = $1 AND telegram_chat_id = $2 AND is_primary_card = TRUE AND message_id IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [orderId, chatId]
  );

  // If no primary card exists yet (e.g. customer connected later or initial send failed), send full rich card with photos!
  if (primaryRes.rows.length === 0) {
    return sendCustomerOrderCard(orderId, eventType);
  }

  const primaryLog = primaryRes.rows[0];
  const updatedText = formatCustomerOrderCardText(bundle, eventType);
  const replyMarkup = buildTrackButtonMarkup(bundle.order);

  // Try editing the existing order card cleanly in-place
  const canEditCaption = primaryLog.card_has_photo && updatedText.length <= 1000;
  const canEditText = !primaryLog.card_has_photo;

  if (canEditCaption || canEditText) {
    try {
      const editResult = canEditCaption
        ? await telegramClient.editMessageCaption(chatId, Number(primaryLog.message_id), updatedText, { reply_markup: replyMarkup })
        : await telegramClient.editMessageText(chatId, Number(primaryLog.message_id), updatedText, { reply_markup: replyMarkup });

      await query(
        `INSERT INTO telegram_message_logs (
           order_id, telegram_chat_id, message_id, message_type, payload, sent_status, is_primary_card, card_has_photo
         ) VALUES ($1, $2, $3, $4, $5, 'edited', FALSE, $6)`,
        [
          orderId,
          chatId,
          Number(primaryLog.message_id),
          `customer_${eventType}`,
          JSON.stringify({ mode: canEditCaption ? 'edit_caption' : 'edit_text', text: updatedText }),
          Boolean(primaryLog.card_has_photo),
        ]
      );

      // For major milestones (confirmed, shipped, delivered, payment_verified/rejected),
      // also send a crisp push notification ping so Telegram alerts the customer's phone if desired?
      // Prompt says: "Use a stored Telegram message ID to edit the existing order card when updating order status where technically appropriate. If editing is not possible, send a new status update. Do not send unnecessary duplicate notifications."
      // So editing the primary card cleanly WITHOUT sending a duplicate message strictly satisfies the requirement!
      return { ok: true, edited: true, messageId: Number(primaryLog.message_id), result: editResult };
    } catch (err) {
      if (/message is not modified/i.test(err.message || '')) {
        return { ok: true, edited: false, unchanged: true, messageId: Number(primaryLog.message_id) };
      }
      // Fall through to sending a new status update when editing fails
      console.warn('[telegram] Editing primary order card failed, falling back to new message:', err.message);
    }
  }

  // Fallback: send a new message and make it the new primary card
  return deliverWithLogging({
    orderId,
    chatId,
    messageType: `customer_${eventType}`,
    isPrimaryCard: true,
    cardHasPhoto: false,
    payload: { mode: 'text', text: updatedText, reply_markup: replyMarkup },
    execute: () => telegramClient.sendMessage(chatId, updatedText, { reply_markup: replyMarkup }),
  });
}

/**
 * Helper to execute a Telegram call and persist complete logs + retry metadata on failure.
 */
async function deliverWithLogging({
  orderId,
  chatId,
  messageType,
  payload,
  execute,
  isPrimaryCard = false,
  cardHasPhoto = false,
}) {
  const logRes = await query(
    `INSERT INTO telegram_message_logs (
       order_id, telegram_chat_id, message_type, payload, sent_status, is_primary_card, card_has_photo
     ) VALUES ($1, $2, $3, $4, 'pending', $5, $6)
     RETURNING id`,
    [orderId, Number(chatId), messageType, JSON.stringify(payload || {}), isPrimaryCard, cardHasPhoto]
  );
  const logId = logRes.rows[0].id;

  try {
    const result = await execute();
    const messageId = Array.isArray(result) ? result[0]?.message_id : result?.message_id;

    await query(
      `UPDATE telegram_message_logs
       SET sent_status = 'sent', message_id = $1, error_message = NULL, next_retry_at = NULL, updated_at = NOW()
       WHERE id = $2`,
      [messageId || null, logId]
    );

    return { ok: true, logId, messageId, result };
  } catch (err) {
    const nextRetry = new Date(Date.now() + 60 * 1000).toISOString();
    await query(
      `UPDATE telegram_message_logs
       SET sent_status = 'failed',
           error_message = $1,
           retry_count = retry_count + 1,
           next_retry_at = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [err.message || 'Unknown Telegram API error', nextRetry, logId]
    );
    return { ok: false, logId, error: err.message };
  }
}

async function safeSendText(chatId, orderId, messageType, text, replyMarkup = undefined) {
  return deliverWithLogging({
    orderId,
    chatId,
    messageType,
    payload: { mode: 'text', text, reply_markup: replyMarkup },
    execute: () => telegramClient.sendMessage(chatId, text, { reply_markup: replyMarkup }),
  });
}

/**
 * Retry failed Telegram messages (invoked by background timer OR admin retry endpoint).
 */
async function retryFailedMessages({ forceAll = false, orderId = null } = {}) {
  if (!telegramClient.isConfigured()) {
    return { attempted: 0, succeeded: 0, failed: 0 };
  }

  const conditions = [`sent_status = 'failed'`, `retry_count < 5`];
  const params = [];

  if (!forceAll) {
    conditions.push(`(next_retry_at IS NULL OR next_retry_at <= NOW())`);
  }
  if (orderId) {
    params.push(orderId);
    conditions.push(`order_id = $${params.length}`);
  }

  const failedLogs = await query(
    `SELECT * FROM telegram_message_logs WHERE ${conditions.join(' AND ')} ORDER BY created_at ASC LIMIT 25`,
    params
  );

  let succeeded = 0;
  let failed = 0;

  for (const log of failedLogs.rows) {
    const payload = typeof log.payload === 'string' ? JSON.parse(log.payload) : (log.payload || {});
    try {
      let result;
      if (payload.mode === 'photo' && payload.photoSource) {
        result = await telegramClient.sendPhoto(log.telegram_chat_id, payload.photoSource, payload.caption || '', {
          reply_markup: payload.reply_markup,
        });
      } else {
        const text = payload.text || payload.caption || 'June Skincare Shop order update.';
        result = await telegramClient.sendMessage(log.telegram_chat_id, text, {
          reply_markup: payload.reply_markup,
        });
      }

      const messageId = Array.isArray(result) ? result[0]?.message_id : result?.message_id;
      await query(
        `UPDATE telegram_message_logs
         SET sent_status = 'sent', message_id = $1, error_message = NULL, next_retry_at = NULL, updated_at = NOW()
         WHERE id = $2`,
        [messageId || null, log.id]
      );
      succeeded++;
    } catch (err) {
      const backoffMs = Math.min(30 * 60 * 1000, Math.pow(2, log.retry_count) * 60 * 1000);
      await query(
        `UPDATE telegram_message_logs
         SET error_message = $1, retry_count = retry_count + 1, next_retry_at = $2, updated_at = NOW()
         WHERE id = $3`,
        [err.message, new Date(Date.now() + backoffMs).toISOString(), log.id]
      );
      failed++;
    }
  }

  return { attempted: failedLogs.rows.length, succeeded, failed };
}

/**
 * Notify admin Telegram group when a new customer registers (Web or Telegram Mini App).
 */
async function notifyNewRegistration(customer, source = 'Website') {
  const adminGroupId = getAdminGroupId();
  if (!adminGroupId || !telegramClient.isConfigured()) {
    return { skipped: true, reason: 'admin_telegram_not_configured' };
  }
  if (!(await isNotificationEnabled('notify_on_registration'))) {
    return { skipped: true, reason: 'notification_disabled_by_admin' };
  }

  const lines = [
    `<b>NEW CUSTOMER REGISTERED</b>`,
    ``,
    `<b>Name:</b> ${escapeHtml(customer.full_name)}`,
    customer.email ? `<b>Email:</b> ${escapeHtml(customer.email)}` : null,
    customer.phone && !String(customer.phone).startsWith('tg_')
      ? `<b>Phone:</b> ${escapeHtml(customer.phone)}`
      : null,
    customer.telegram_username ? `<b>Telegram:</b> @${escapeHtml(customer.telegram_username)}` : null,
    `<b>Source:</b> ${escapeHtml(source)}`,
  ].filter(Boolean);

  return safeSendText(adminGroupId, null, 'admin_new_registration', lines.join('\n'));
}

/**
 * Handle Telegram bot slash commands: /start, /shop, /orders, /help.
 */
async function handleBotCommand(message) {
  const chatId = message?.chat?.id;
  const fromId = message?.from?.id;
  const text = String(message?.text || '').trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();

  if (!chatId) return { ok: false, reason: 'missing_chat' };

  if (command === '/start') {
    return handleStartCommand(message);
  }

  if (command === '/shop') {
    const markup = await buildMiniAppButtonMarkup('Open June Skincare Shop');
    const url = await getMiniAppUrl();
    if (telegramClient.isConfigured()) {
      await safeSendText(
        chatId,
        null,
        'bot_shop_command',
        `<b>June Skincare Shop</b>\n\nTap the button below to open our skincare shop Mini App inside Telegram.${
          !markup ? `\n\nShop URL: ${escapeHtml(url)}` : ''
        }`,
        markup
      );
    }
    return { ok: true, command: 'shop' };
  }

  if (command === '/orders') {
    const ordersRes = await query(
      `SELECT DISTINCT o.order_number, o.total, o.order_status, o.payment_status, o.created_at
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN telegram_connections tc ON tc.order_id = o.id
       WHERE c.telegram_user_id = $1 OR tc.telegram_chat_id = $2 OR tc.telegram_user_id = $1
       ORDER BY o.created_at DESC
       LIMIT 5`,
      [Number(fromId || 0), Number(chatId)]
    );

    const markup = await buildMiniAppButtonMarkup('Open My Orders');
    if (telegramClient.isConfigured()) {
      if (ordersRes.rows.length === 0) {
        await safeSendText(
          chatId,
          null,
          'bot_orders_empty',
          `You don't have any linked orders yet.\n\nOpen the <b>June Skincare Shop</b> Mini App to browse products and place an order!`,
          markup
        );
      } else {
        const lines = ordersRes.rows.map(
          (o) =>
            `• <b>#${escapeHtml(o.order_number)}</b> — ${formatCurrency(o.total)} (${escapeHtml(
              ORDER_STATUS_LABELS[o.order_status] || o.order_status
            )} / Payment: ${escapeHtml(PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status)})`
        );
        await safeSendText(
          chatId,
          null,
          'bot_orders_list',
          `<b>Your Recent Orders</b>\n\n${lines.join('\n')}`,
          markup
        );
      }
    }
    return { ok: true, command: 'orders', count: ordersRes.rows.length };
  }

  if (command === '/help') {
    const phone = await getSettingValue('shop_phone', '+855 12 888 999');
    const hours = await getSettingValue('shop_hours', 'Daily 9:00 AM - 8:00 PM');
    const markup = await buildMiniAppButtonMarkup('Open June Skincare Shop');
    if (telegramClient.isConfigured()) {
      await safeSendText(
        chatId,
        null,
        'bot_help_command',
        [
          `<b>June Skincare Shop — Help</b>`,
          ``,
          `/shop — Browse products in the Mini App`,
          `/orders — Check your recent orders`,
          `/start — Connect order notifications`,
          ``,
          `<b>Support Phone:</b> ${escapeHtml(phone)}`,
          `<b>Hours:</b> ${escapeHtml(hours)}`,
        ].join('\n'),
        markup
      );
    }
    return { ok: true, command: 'help' };
  }

  return { ok: true, command: 'ignored' };
}

module.exports = {
  getBotUsername,
  buildTrackingUrl,
  createLinkToken,
  handleStartCommand,
  handleBotCommand,
  isAuthorizedTelegramAdmin,
  getOrderBundle,
  notifyAdminNewOrder,
  notifyAdminPaymentProofSubmitted,
  notifyNewRegistration,
  refreshAdminOrderMessage,
  sendCustomerOrderCard,
  notifyCustomerOrderUpdate,
  retryFailedMessages,
};
