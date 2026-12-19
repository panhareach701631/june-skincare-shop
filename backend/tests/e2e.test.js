const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// Configure isolated test environment BEFORE loading app modules
process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.DATABASE_URL = '';
process.env.TELEGRAM_BOT_TOKEN = 'test_bot_token_123456:ABCDEF';
process.env.TELEGRAM_BOT_USERNAME = 'JuneSkinCareShopBot';
process.env.TELEGRAM_ADMIN_GROUP_ID = '-1009876543210';
process.env.TELEGRAM_ADMIN_USER_IDS = '777001,777002';
process.env.TELEGRAM_WEBHOOK_SECRET = 'super_secret_webhook_token_test';
process.env.FRONTEND_URL = 'https://juneskincare.shop';

const { createMockTelegramServer } = require('./mockTelegramServer');
const { createApp } = require('../src/app');
const { seedDatabase } = require('../src/db/seed');
const { query, closeDb } = require('../src/config/db');
const telegramService = require('../src/services/telegramService');
const realtimeService = require('../src/services/realtimeService');

let mockTg;
let apiServer;
let apiBaseUrl;
let adminToken;
let seededProducts = [];
let seededZones = [];

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

async function sendWebhook(update, secret = process.env.TELEGRAM_WEBHOOK_SECRET) {
  const headers = { 'Content-Type': 'application/json' };
  if (secret !== null) {
    headers['x-telegram-bot-api-secret-token'] = secret;
  }
  return apiFetch('/api/telegram/webhook', {
    method: 'POST',
    headers,
    body: JSON.stringify(update),
  });
}

test.before(async () => {
  mockTg = createMockTelegramServer();
  const mockUrl = await mockTg.start();
  process.env.TELEGRAM_API_BASE_URL = mockUrl;

  await seedDatabase({ silent: true });

  const app = createApp();
  apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const addr = apiServer.address();
  apiBaseUrl = `http://127.0.0.1:${addr.port}`;

  // Admin login
  const loginRes = await apiFetch('/api/admin/auth/login', {
    method: 'POST',
    json: {
      email: process.env.ADMIN_DEFAULT_EMAIL || 'admin@juneskincare.shop',
      password: process.env.ADMIN_DEFAULT_PASSWORD || 'JuneAdmin2026!',
    },
  });
  assert.equal(loginRes.status, 200);
  adminToken = loginRes.data.token;

  const prodRes = await apiFetch('/api/products');
  assert.equal(prodRes.status, 200);
  seededProducts = prodRes.data.items;
  assert.ok(seededProducts.length >= 6);

  const zoneRes = await apiFetch('/api/delivery-zones');
  assert.equal(zoneRes.status, 200);
  seededZones = zoneRes.data.zones;
  assert.ok(seededZones.length >= 4);
});

test.after(async () => {
  realtimeService.closeAllStreams();
  if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
  if (mockTg) await mockTg.stop();
  await closeDb();
});

test('1. Health check & public storefront endpoints work cleanly', async () => {
  const health = await apiFetch('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.database.connected, true);
  assert.equal(health.data.telegram.bot_username, 'JuneSkinCareShopBot');

  const settings = await apiFetch('/api/settings/public');
  assert.equal(settings.status, 200);
  assert.equal(settings.data.settings.shop_name, 'June Skincare Shop');

  const filters = await apiFetch('/api/products/meta/filters');
  assert.equal(filters.status, 200);
  assert.ok(filters.data.categories.length >= 5);
  assert.ok(filters.data.brands.length >= 4);

  const detail = await apiFetch(`/api/products/${seededProducts[0].slug}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.data.ingredients);
  assert.ok(detail.data.images.length >= 1);
});

test('2. Complete End-to-End Customer -> Admin Group -> Customer Telegram Workflow (steps 1-15)', async () => {
  mockTg.resetCalls();
  const cleanser = seededProducts.find((p) => p.slug.includes('cleanser'));
  const sunscreen = seededProducts.find((p) => p.slug.includes('sunscreen'));
  const zone = seededZones[0]; // Phnom Penh Inner City ($1.50, free >= $45)

  const initialCleanserStock = cleanser.stock_quantity;
  const initialSunscreenStock = sunscreen.stock_quantity;

  // Step 3: Guest checkout with 2 products (Cleanser x1 = $16, Sunscreen x1 = $14 -> subtotal $30, delivery $1.50, total $31.50)
  // Note: intentionally omit pre-checkout Telegram connection here so we also test connecting Telegram right after checkout
  const checkoutRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Dara Sok',
      customer_phone: '012 345 678',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 2',
        street: 'House 18, Street 310',
      },
      delivery_instructions: 'Please call upon arrival',
      payment_method: 'COD',
      expected_delivery_fee: zone.delivery_fee,
      items: [
        { product_id: cleanser.id, quantity: 1 },
        { product_id: sunscreen.id, quantity: 1 },
      ],
    },
  });

  assert.equal(checkoutRes.status, 201, JSON.stringify(checkoutRes.data));
  const order = checkoutRes.data.order;
  assert.match(order.order_number, /^JUNE\d{4}$/);
  assert.equal(Number(order.subtotal), Number((cleanser.effective_price + sunscreen.effective_price).toFixed(2)));
  assert.equal(Number(order.delivery_fee), zone.delivery_fee);
  assert.equal(Number(order.total), Number((Number(order.subtotal) + zone.delivery_fee).toFixed(2)));

  // Verify stock was atomically deducted in PostgreSQL
  const stockCheck = await query(`SELECT product_id, quantity FROM inventory WHERE product_id IN ($1, $2)`, [
    cleanser.id,
    sunscreen.id,
  ]);
  const stockById = Object.fromEntries(stockCheck.rows.map((r) => [r.product_id, Number(r.quantity)]));
  assert.equal(stockById[cleanser.id], initialCleanserStock - 1);
  assert.equal(stockById[sunscreen.id], initialSunscreenStock - 1);

  // Step 5: Verify Admin Telegram Group received notification with inline buttons
  const adminCall = mockTg.calls.find(
    (c) => c.method === 'sendMessage' && String(c.body.chat_id) === process.env.TELEGRAM_ADMIN_GROUP_ID
  );
  assert.ok(adminCall, 'Admin group should receive NEW ORDER RECEIVED notification');
  assert.ok(adminCall.body.text.includes(`#${order.order_number}`));
  assert.ok(adminCall.body.text.includes('Dara Sok'));
  assert.ok(adminCall.body.reply_markup.inline_keyboard.length >= 1);

  // Step 6: Customer clicks "Connect Telegram" -> generates short-lived single-use linking token (no PII!)
  const linkRes = await apiFetch('/api/orders/telegram/link-session', {
    method: 'POST',
    json: { order_id: order.id, tracking_token: order.tracking_token },
  });
  assert.equal(linkRes.status, 201);
  assert.ok(linkRes.data.deep_link_url.startsWith('https://t.me/JuneSkinCareShopBot?start='));
  assert.ok(!linkRes.data.token.includes('Dara'), 'Token must NOT expose customer PII');
  assert.ok(!linkRes.data.token.includes('012'), 'Token must NOT expose customer phone');

  // Customer presses Start in Telegram -> webhook validates token & sends product photos + rich order confirmation card
  mockTg.resetCalls();
  const customerChatId = 555001122;
  const startRes = await sendWebhook({
    update_id: 1001,
    message: {
      message_id: 10,
      chat: { id: customerChatId, type: 'private' },
      from: { id: customerChatId, first_name: 'Dara', username: 'dara_sok' },
      text: `/start ${linkRes.data.token}`,
    },
  });
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.result.linked, true);

  // Step 7: Customer received product images (sendMediaGroup for 2 products!) + order confirmation card with "Track My Order" button
  const mediaGroupCall = mockTg.calls.find((c) => c.method === 'sendMediaGroup');
  assert.ok(mediaGroupCall, 'Customer should receive real product photos via sendMediaGroup');
  assert.equal(mediaGroupCall.isMultipart, true, 'Local seed product photos should be uploaded via multipart form-data');

  const cardCall = mockTg.calls.find(
    (c) => c.method === 'sendMessage' && Number(c.body.chat_id) === customerChatId
  );
  assert.ok(cardCall, 'Customer should receive rich order card');
  assert.ok(cardCall.body.text.includes(order.order_number));
  assert.ok(cardCall.body.text.includes('June Skincare Shop'));
  assert.equal(cardCall.body.reply_markup.inline_keyboard[0][0].text, 'Track My Order');
  assert.ok(cardCall.body.reply_markup.inline_keyboard[0][0].url.includes(order.tracking_token));

  // Verify live Telegram status endpoint shows connected
  const tgStatus = await apiFetch(
    `/api/orders/telegram/status?order_id=${order.id}&tracking_token=${order.tracking_token}`
  );
  assert.equal(tgStatus.status, 200);
  assert.equal(tgStatus.data.connected, true);

  // Step 8-9: Authorized Admin clicks "Confirm Order" in Telegram group -> updates DB, edits customer card!
  mockTg.resetCalls();
  const confirmCb = await sendWebhook({
    update_id: 1002,
    callback_query: {
      id: 'cb_confirm_001',
      from: { id: 777001, first_name: 'June Admin', username: 'june_admin' },
      data: `order:confirmed:${order.id}`,
    },
  });
  assert.equal(confirmCb.status, 200);
  assert.equal(confirmCb.data.result.ok, true, JSON.stringify(confirmCb.data));
  assert.equal(confirmCb.data.result.order.order_status, 'confirmed');

  const customerEditConfirm = mockTg.calls.find(
    (c) => c.method === 'editMessageText' && Number(c.body.chat_id) === customerChatId
  );
  assert.ok(customerEditConfirm, 'Customer order card should be edited in-place on confirmation');
  assert.ok(customerEditConfirm.body.text.includes('Your order has been confirmed!'));

  // Step 10-11: Admin marks Processing -> Customer receives update
  mockTg.resetCalls();
  const procCb = await sendWebhook({
    update_id: 1003,
    callback_query: {
      id: 'cb_processing_001',
      from: { id: 777001, first_name: 'June Admin' },
      data: `order:processing:${order.id}`,
    },
  });
  assert.equal(procCb.data.result.order.order_status, 'processing');
  assert.ok(
    mockTg.calls.some(
      (c) => c.method === 'editMessageText' && Number(c.body.chat_id) === customerChatId && c.body.text.includes('Processing')
    )
  );

  // Step 12-13: Admin marks Shipped (via Admin Dashboard API with tracking ref) -> Customer receives shipping update
  mockTg.resetCalls();
  const shipRes = await apiFetch(`/api/admin/orders/${order.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: {
      status: 'shipped',
      carrier: 'J&T Express',
      tracking_reference: 'JT-889900',
      delivery_notes: 'Courier arriving between 2-4 PM',
    },
  });
  assert.equal(shipRes.status, 200);
  assert.equal(shipRes.data.order.order_status, 'shipped');
  assert.ok(
    mockTg.calls.some(
      (c) => c.method === 'editMessageText' && Number(c.body.chat_id) === customerChatId && c.body.text.includes('JT-889900')
    )
  );

  // Step 14-15: Admin marks Delivered via Telegram -> Customer receives final notification
  mockTg.resetCalls();
  const delivCb = await sendWebhook({
    update_id: 1004,
    callback_query: {
      id: 'cb_delivered_001',
      from: { id: 777001, first_name: 'June Admin' },
      data: `order:delivered:${order.id}`,
    },
  });
  assert.equal(delivCb.data.result.order.order_status, 'delivered');
  assert.ok(
    mockTg.calls.some(
      (c) => c.method === 'editMessageText' && Number(c.body.chat_id) === customerChatId && c.body.text.includes('delivered')
    )
  );

  // Verify secure tracking page returns complete timeline and masks sensitive info
  const trackByToken = await apiFetch(`/api/orders/track?token=${order.tracking_token}`);
  assert.equal(trackByToken.status, 200);
  assert.equal(trackByToken.data.order.order_status, 'delivered');
  assert.equal(trackByToken.data.order.status_history.length, 5);
  assert.ok(trackByToken.data.order.customer_phone_masked.includes('***'));

  const trackByPair = await apiFetch(
    `/api/orders/track?orderNumber=${order.order_number}&phone=012345678`
  );
  assert.equal(trackByPair.status, 200);
  assert.equal(trackByPair.data.order.order_number, order.order_number);

  // Verify audit logs recorded all admin actions
  const auditRes = await query(`SELECT action FROM audit_logs WHERE entity_id = $1`, [order.id]);
  assert.ok(auditRes.rows.length >= 4, 'Audit logs should record all status transitions');
});

test('3. Edge Cases: Invalid checkout, insufficient stock, incorrect delivery fee, tampered totals', async () => {
  const lowStockProd = seededProducts.find((p) => p.stock_quantity <= 5);
  const zone = seededZones[0];

  // 3a. Invalid checkout payload (missing fields, bad phone)
  const badCheckout = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'A',
      customer_phone: '123',
      delivery_zone_id: 'not-a-uuid',
      payment_method: 'BITCOIN',
      items: [],
    },
  });
  assert.equal(badCheckout.status, 400);
  assert.ok(badCheckout.data.errors.length >= 4);

  // 3b. Insufficient stock (requesting 99 units when only 4 exist)
  const oversell = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Sophea Chan',
      customer_phone: '098765432',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Tuol Kork',
        commune: 'Boeung Kak 1',
        village: 'Phum 1',
        street: 'St 289',
      },
      payment_method: 'COD',
      items: [{ product_id: lowStockProd.id, quantity: 99 }],
    },
  });
  assert.equal(oversell.status, 409);
  assert.match(oversell.data.error, /Insufficient stock/i);

  // 3c. Incorrect / tampered delivery fee
  const wrongFee = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Sophea Chan',
      customer_phone: '098765432',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Tuol Kork',
        commune: 'Boeung Kak 1',
        village: 'Phum 1',
        street: 'St 289',
      },
      payment_method: 'COD',
      expected_delivery_fee: 0, // Tampered! Subtotal is $15 (< $45 free threshold)
      items: [{ product_id: lowStockProd.id, quantity: 1 }],
    },
  });
  assert.equal(wrongFee.status, 400);
  assert.match(wrongFee.data.error, /Delivery fee mismatch/i);
});

test('4. Security: Invalid webhook secret, unauthorized admin callback, invalid/reused link token, duplicate callback, unauthorized tracking', async () => {
  const prod = seededProducts[0];
  const zone = seededZones[0];

  // Pre-connect Telegram during checkout (single product -> tests sendPhoto primary card!)
  const linkSessionRes = await apiFetch('/api/orders/telegram/link-session', {
    method: 'POST',
    json: {},
  });
  assert.equal(linkSessionRes.status, 201);
  const { token, checkout_session_id } = linkSessionRes.data;

  // 4a. Webhook with wrong secret token -> 401
  const badSecretRes = await sendWebhook({ update_id: 2001 }, 'wrong_secret');
  assert.equal(badSecretRes.status, 401);

  // 4b. Invalid linking token -> rejected cleanly
  const badTokenStart = await sendWebhook({
    update_id: 2002,
    message: {
      chat: { id: 666001, type: 'private' },
      from: { id: 666001, first_name: 'Stranger' },
      text: '/start completely_fake_invalid_token_xyz',
    },
  });
  assert.equal(badTokenStart.status, 200);
  assert.equal(badTokenStart.data.result.ok, false);
  assert.equal(badTokenStart.data.result.code, 'INVALID_TOKEN');

  // Redeem valid checkout token once
  const validStart = await sendWebhook({
    update_id: 2003,
    message: {
      chat: { id: 666002, type: 'private' },
      from: { id: 666002, first_name: 'Sreyneang' },
      text: `/start ${token}`,
    },
  });
  assert.equal(validStart.data.result.linked, true);

  // 4c. Token reuse attempt -> strictly rejected!
  const reuseStart = await sendWebhook({
    update_id: 2004,
    message: {
      chat: { id: 666999, type: 'private' },
      from: { id: 666999, first_name: 'Attacker' },
      text: `/start ${token}`,
    },
  });
  assert.equal(reuseStart.data.result.ok, false);
  assert.equal(reuseStart.data.result.code, 'TOKEN_ALREADY_USED');

  // Place KHQR order linked to checkout_session_id -> triggers sendPhoto primary card!
  mockTg.resetCalls();
  const khqrOrderRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Sreyneang Kim',
      customer_phone: '077 112 233',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Daun Penh',
        commune: 'Wat Phnom',
        village: 'Phum 4',
        street: 'House 22, St 102',
      },
      payment_method: 'KHQR',
      checkout_session_id,
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(khqrOrderRes.status, 201);
  const khqrOrder = khqrOrderRes.data.order;
  assert.equal(khqrOrderRes.data.telegram_connected, true);
  assert.ok(
    mockTg.calls.some((c) => c.method === 'sendPhoto' && c.isMultipart === true),
    'Single-product order should send photo card via sendPhoto'
  );

  // 4d. Unauthorized Telegram user clicks admin Confirm Order button -> blocked & audited!
  mockTg.resetCalls();
  const unauthCb = await sendWebhook({
    update_id: 2005,
    callback_query: {
      id: 'cb_unauth_999',
      from: { id: 999888777, first_name: 'Random Intruder' },
      data: `order:confirmed:${khqrOrder.id}`,
    },
  });
  assert.equal(unauthCb.status, 200);
  assert.equal(unauthCb.data.result.ok, false);
  assert.equal(unauthCb.data.result.code, 'UNAUTHORIZED_ADMIN');
  const orderAfterUnauth = await query(`SELECT order_status FROM orders WHERE id = $1`, [khqrOrder.id]);
  assert.equal(orderAfterUnauth.rows[0].order_status, 'pending', 'Order must remain pending after unauthorized click');

  // 4e. Duplicate Telegram callback -> idempotent, processed only once!
  const dupCbPayload = {
    update_id: 2006,
    callback_query: {
      id: 'cb_idempotent_confirm_1',
      from: { id: 777001, first_name: 'June Admin' },
      data: `order:confirmed:${khqrOrder.id}`,
    },
  };
  const firstConfirm = await sendWebhook(dupCbPayload);
  assert.equal(firstConfirm.data.result.ok, true);
  mockTg.resetCalls();
  const secondConfirm = await sendWebhook(dupCbPayload);
  assert.equal(secondConfirm.data.result.duplicate, true);
  assert.equal(
    mockTg.calls.filter((c) => c.method === 'editMessageCaption' || c.method === 'sendMessage').length,
    0,
    'Duplicate callback must NOT send duplicate notifications'
  );

  // 4f. KHQR payment proof upload -> NEVER auto-verified; admin rejects payment -> customer notified!
  const form = new FormData();
  form.append('tracking_token', khqrOrder.tracking_token);
  form.append('transaction_reference', 'KHQR-REF-998877');
  form.append('proof', new Blob([Buffer.from('fake-png-receipt-bytes')], { type: 'image/png' }), 'receipt.png');

  const proofRes = await apiFetch(`/api/orders/${khqrOrder.id}/payment-proof`, {
    method: 'POST',
    body: form,
  });
  assert.equal(proofRes.status, 200);
  assert.equal(proofRes.data.payment_status, 'submitted', 'Uploaded screenshot must NEVER auto-verify payment');

  mockTg.resetCalls();
  const rejectPayRes = await apiFetch(`/api/admin/payments/${khqrOrder.id}/review`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { status: 'rejected', rejection_reason: 'Amount did not match bank statement' },
  });
  assert.equal(rejectPayRes.status, 200);
  assert.equal(rejectPayRes.data.order.payment_status, 'rejected');
  assert.ok(
    mockTg.calls.some((c) => c.method === 'editMessageCaption' || c.method === 'sendMessage'),
    'Customer should receive Telegram notification when payment is rejected'
  );

  // 4g. Unauthorized order tracking (wrong phone or invalid token -> 404)
  const wrongPhoneTrack = await apiFetch(
    `/api/orders/track?orderNumber=${khqrOrder.order_number}&phone=011000000`
  );
  assert.equal(wrongPhoneTrack.status, 404);

  const wrongTokenTrack = await apiFetch(`/api/orders/track?token=unguessable_wrong_token_123456`);
  assert.equal(wrongTokenTrack.status, 404);

  // 4h. Unauthenticated access to Admin endpoints -> 401
  const unauthAdmin = await apiFetch('/api/admin/orders');
  assert.equal(unauthAdmin.status, 401);
});

test('5. Resilience: Telegram API failure logging & automatic retry recovery + edit fallback', async () => {
  const prod = seededProducts[1];
  const zone = seededZones[0];

  // Simulate Telegram outage during checkout
  mockTg.resetCalls();
  mockTg.setFailure({ failAlways: true, statusCode: 503, description: 'Telegram temporarily unavailable' });

  const orderRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Vanna Meas',
      customer_phone: '015 444 555',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Sen Sok',
        commune: 'Tuek Thla',
        village: 'Phum 3',
        street: 'House 7, St 1986',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });

  // Order MUST still be saved cleanly to PostgreSQL even if Telegram API is down!
  assert.equal(orderRes.status, 201);
  assert.equal(orderRes.data.notifications.admin.ok, false);

  const failedLogs = await query(
    `SELECT id, sent_status, retry_count FROM telegram_message_logs WHERE order_id = $1 AND sent_status = 'failed'`,
    [orderRes.data.order.id]
  );
  assert.equal(failedLogs.rows.length, 1);

  // Restore Telegram API and run retry
  mockTg.clearFailure();
  mockTg.resetCalls();
  const retryResult = await telegramService.retryFailedMessages({
    forceAll: true,
    orderId: orderRes.data.order.id,
  });
  assert.equal(retryResult.attempted, 1);
  assert.equal(retryResult.succeeded, 1);
  assert.equal(retryResult.failed, 0);

  const recoveredLog = await query(
    `SELECT sent_status, message_id FROM telegram_message_logs WHERE id = $1`,
    [failedLogs.rows[0].id]
  );
  assert.equal(recoveredLog.rows[0].sent_status, 'sent');
  assert.ok(recoveredLog.rows[0].message_id);
});

test('6. Admin Dashboard, Product Management, Delivery Zones, Reports & CSV Export', async () => {
  const dash = await apiFetch('/api/admin/dashboard', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.kpis.total_orders >= 3);
  assert.ok(dash.data.kpis.total_sales > 0);
  assert.ok(dash.data.low_stock_alerts.length >= 1);

  const reports = await apiFetch('/api/admin/reports/summary', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(reports.status, 200);
  assert.ok(reports.data.daily_sales.length >= 1);

  const csvRes = await apiFetch('/api/admin/reports/export/csv?type=orders', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(csvRes.status, 200);
  assert.ok(String(csvRes.data).includes('Order Number,Date (ISO)'));
  assert.ok(String(csvRes.data).includes('JUNE0001'));

  const xlsRes = await apiFetch('/api/admin/reports/export/csv?type=orders&format=xls', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(xlsRes.status, 200);
  assert.ok(String(xlsRes.data).includes('<table'));

  // Customers list & detail with order history
  const custRes = await apiFetch('/api/admin/customers', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(custRes.status, 200);
  assert.ok(custRes.data.customers.length >= 2);

  const custDetail = await apiFetch(`/api/admin/customers/${custRes.data.customers[0].id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(custDetail.status, 200);
  assert.ok(custDetail.data.orders.length >= 1);

  // Quick inventory update
  const invRes = await apiFetch(`/api/admin/products/${seededProducts[0].id}/inventory`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { quantity: 48, low_stock_threshold: 6 },
  });
  assert.equal(invRes.status, 200);
  assert.equal(invRes.data.inventory.quantity, 48);
});

test('7. Card edit fallback when editing fails & automatic stock restoration when admin rejects an order', async () => {
  const prod = seededProducts[2];
  const zone = seededZones[0];

  // Record current stock
  const beforeStockRes = await query(`SELECT quantity FROM inventory WHERE product_id = $1`, [prod.id]);
  const stockBefore = Number(beforeStockRes.rows[0].quantity);

  // Connect customer Telegram before checkout
  const linkRes = await apiFetch('/api/orders/telegram/link-session', { method: 'POST', json: {} });
  await sendWebhook({
    update_id: 3001,
    message: {
      chat: { id: 888111, type: 'private' },
      from: { id: 888111, first_name: 'Nita' },
      text: `/start ${linkRes.data.token}`,
    },
  });

  // Place order for 2 units
  mockTg.resetCalls();
  const ordRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Nita Pov',
      customer_phone: '089 222 333',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'Tonle Bassac',
        village: 'Phum 1',
        street: 'House 5, St 21',
      },
      payment_method: 'COD',
      checkout_session_id: linkRes.data.checkout_session_id,
      items: [{ product_id: prod.id, quantity: 2 }],
    },
  });
  assert.equal(ordRes.status, 201);
  const orderId = ordRes.data.order.id;

  const midStockRes = await query(`SELECT quantity FROM inventory WHERE product_id = $1`, [prod.id]);
  assert.equal(Number(midStockRes.rows[0].quantity), stockBefore - 2);

  // Simulate Telegram editMessage failure (e.g. customer deleted original card) -> must fall back to sendMessage!
  mockTg.resetCalls();
  mockTg.setFailure({ failEditCaption: true, statusCode: 400, description: 'Bad Request: message to edit not found' });

  const rejectCb = await sendWebhook({
    update_id: 3002,
    callback_query: {
      id: 'cb_reject_restore_001',
      from: { id: 777001, first_name: 'June Admin' },
      data: `order:rejected:${orderId}`,
    },
  });
  mockTg.clearFailure();
  assert.equal(rejectCb.data.result.ok, true);
  assert.equal(rejectCb.data.result.order.order_status, 'rejected');

  // Verify fallback sendMessage was delivered to customer
  assert.ok(
    mockTg.calls.some((c) => c.method === 'sendMessage' && Number(c.body.chat_id) === 888111),
    'Should fall back cleanly to sending a new Telegram status update when editing fails'
  );

  // Verify stock was automatically restored in PostgreSQL
  const afterStockRes = await query(`SELECT quantity FROM inventory WHERE product_id = $1`, [prod.id]);
  assert.equal(Number(afterStockRes.rows[0].quantity), stockBefore, 'Stock must be restored when order is rejected');

  // Verify Admin Delivery Zone creation & Product creation
  const newZoneRes = await apiFetch('/api/admin/delivery/zones', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: {
      province: 'Takeo',
      zone_name: 'Takeo Town',
      delivery_fee: 2.5,
      free_delivery_threshold: 55,
      estimated_days: '2 business days',
    },
  });
  assert.equal(newZoneRes.status, 201);
});

test('8. Excel (.xlsx) Payment Reports, Filters, Telegram Document Delivery & Period-Scoped Clear History', async () => {
  const ExcelJS = require('exceljs');
  const prod = seededProducts[0];
  const zone = seededZones[0];

  // Create two verified payments: one in PREVIOUS month, one in CURRENT month
  const now = new Date();
  const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 10, 0, 0));
  const prevMonthKey = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const curMonthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  // Place old-month order & mark paid
  const oldOrderRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Old Month Member',
      customer_phone: '012 999 001',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 1',
        street: 'St 310',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(oldOrderRes.status, 201);
  const oldOrderId = oldOrderRes.data.order.id;

  await apiFetch(`/api/admin/payments/${oldOrderId}/review`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { status: 'paid' },
  });

  // Backdate that payment & order to previous month
  await query(`UPDATE orders SET created_at = $1 WHERE id = $2`, [prevMonthDate.toISOString(), oldOrderId]);
  await query(`UPDATE payments SET created_at = $1, verified_at = $1 WHERE order_id = $2`, [
    prevMonthDate.toISOString(),
    oldOrderId,
  ]);

  // Place current-month order & mark paid
  const curOrderRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Current Month Member',
      customer_phone: '012 999 002',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 2',
        street: 'St 312',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 2 }],
    },
  });
  assert.equal(curOrderRes.status, 201);
  const curOrderId = curOrderRes.data.order.id;

  await apiFetch(`/api/admin/payments/${curOrderId}/review`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { status: 'paid' },
  });

  // 8a. Test all 6 filter presets
  for (const preset of ['this_month', 'last_month', 'last_3_months', 'last_6_months', 'this_year']) {
    const sumRes = await apiFetch(`/api/admin/reports/summary?preset=${preset}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sumRes.status, 200);
    assert.ok(sumRes.data.payment_summary);
    assert.ok(Array.isArray(sumRes.data.payment_records));
  }

  // Last month filter must contain Old Month Member and NOT Current Month Member
  const lastMonthRes = await apiFetch('/api/admin/reports/summary?preset=last_month', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.ok(
    lastMonthRes.data.payment_records.some((r) => r.member_name === 'Old Month Member'),
    'Last month filter should include previous month payment'
  );
  assert.ok(
    !lastMonthRes.data.payment_records.some((r) => r.member_name === 'Current Month Member'),
    'Last month filter must exclude current month payment'
  );

  // 8b. Generate Excel (.xlsx) report & verify Telegram sendDocument delivery
  mockTg.resetCalls();
  const genRes = await apiFetch('/api/admin/reports/excel', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { preset: 'last_month', sendToTelegram: true },
  });
  assert.equal(genRes.status, 201, JSON.stringify(genRes.data));
  assert.match(genRes.data.report.filename, /^Payment_Report_[A-Za-z]+_\d{4}\.xlsx$/);
  assert.equal(genRes.data.report.telegram_status, 'sent');
  assert.equal(genRes.data.telegram.sent, true);

  const sendDocCall = mockTg.calls.find((c) => c.method === 'sendDocument');
  assert.ok(sendDocCall, 'Telegram sendDocument must be called with generated Excel file');
  assert.equal(sendDocCall.isMultipart, true);

  // 8c. Download saved .xlsx and parse it cleanly with ExcelJS
  const dlRaw = await fetch(
    `${apiBaseUrl}/api/admin/reports/history/${genRes.data.report.id}/download`,
    { headers: { Authorization: `Bearer ${adminToken}` } }
  );
  assert.equal(dlRaw.status, 200);
  const dlBuf = Buffer.from(await dlRaw.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(dlBuf);
  const ws = wb.getWorksheet('Payment Report');
  assert.ok(ws, 'Downloaded file must be a valid .xlsx workbook containing Payment Report sheet');

  // 8d. Telegram failure handling on report generation + resend recovery
  mockTg.setFailure({ failAlways: true, statusCode: 503, description: 'Telegram doc upload failed' });
  const failGenRes = await apiFetch('/api/admin/reports/excel', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { preset: 'this_month', sendToTelegram: true },
  });
  mockTg.clearFailure();
  assert.equal(failGenRes.status, 201);
  assert.equal(failGenRes.data.report.telegram_status, 'failed');

  const resendRes = await apiFetch(
    `/api/admin/reports/history/${failGenRes.data.report.id}/resend-telegram`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    }
  );
  assert.equal(resendRes.status, 200);
  assert.equal(resendRes.data.sent, true);
  assert.equal(resendRes.data.report.telegram_status, 'sent');

  // 8e. Current month clearing must be blocked by default
  const blockedCur = await apiFetch('/api/admin/reports/clear-history', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { month: curMonthKey },
  });
  assert.equal(blockedCur.status, 400);

  // 8f. Pending Telegram report warning check before clearing previous month
  await query(`UPDATE payment_reports SET telegram_status = 'pending' WHERE id = $1`, [
    genRes.data.report.id,
  ]);
  const warnPending = await apiFetch('/api/admin/reports/clear-history', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { month: prevMonthKey },
  });
  assert.equal(warnPending.status, 409, 'Should warn/block when pending Telegram reports exist');

  // 8g. Clear ONLY previous month with explicit confirmation
  const custCountBefore = (await query(`SELECT COUNT(*)::int AS cnt FROM customers`)).rows[0].cnt;
  const clearRes = await apiFetch('/api/admin/reports/clear-history', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { month: prevMonthKey, confirmPendingReports: true },
  });
  assert.equal(clearRes.status, 200, JSON.stringify(clearRes.data));
  assert.equal(clearRes.data.cleared_payments_count, 1);
  assert.equal(clearRes.data.cleared_reports_count, 1);

  // Verify previous month is now fresh ($0), current month is UNTOUCHED, and NO customer accounts were deleted!
  const afterPrev = await apiFetch('/api/admin/reports/summary?preset=last_month', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(afterPrev.data.payment_records.length, 0);
  assert.equal(afterPrev.data.payment_summary.total_collected, 0);

  const curPaymentStillThere = await query(`SELECT status FROM payments WHERE order_id = $1`, [
    curOrderId,
  ]);
  assert.equal(curPaymentStillThere.rows.length, 1);
  assert.equal(curPaymentStillThere.rows[0].status, 'paid');

  const custCountAfter = (await query(`SELECT COUNT(*)::int AS cnt FROM customers`)).rows[0].cnt;
  assert.equal(custCountAfter, custCountBefore, 'Clear History must NEVER delete customer accounts');

  // Verify restarted cycle: order can cleanly record a fresh payment again with zero duplicate conflicts
  const freshPayRes = await apiFetch(`/api/admin/payments/${oldOrderId}/review`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { status: 'paid', note: 'Fresh payment cycle recorded' },
  });
  assert.equal(freshPayRes.status, 200);
  assert.equal(freshPayRes.data.order.payment_status, 'paid');
});

test('9. Customer Auth (Register, Login, Profile, Order History, Login History, Logout & Admin Suspension)', async () => {
  const prod = seededProducts[0];
  const zone = seededZones[0];

  // 9a. Register a new customer account
  mockTg.resetCalls();
  const regRes = await apiFetch('/api/auth/register', {
    method: 'POST',
    json: {
      full_name: 'Lina Sok',
      email: 'lina.sok@example.com',
      phone: '015 777 888',
      password: 'Password123!',
    },
  });
  assert.equal(regRes.status, 201, JSON.stringify(regRes.data));
  assert.ok(regRes.data.token);
  assert.equal(regRes.data.customer.email, 'lina.sok@example.com');
  const customerId = regRes.data.customer.id;
  let customerToken = regRes.data.token;

  // Admin notification sent for registration
  assert.ok(
    mockTg.calls.some((c) => c.method === 'sendMessage' && String(c.body.text || '').includes('NEW CUSTOMER REGISTERED')),
    'Should notify admin Telegram group on new customer registration when enabled'
  );

  // 9b. Duplicate email rejected
  const dupReg = await apiFetch('/api/auth/register', {
    method: 'POST',
    json: {
      full_name: 'Lina Duplicate',
      email: 'LINA.SOK@example.com',
      phone: '015 999 000',
      password: 'Password123!',
    },
  });
  assert.equal(dupReg.status, 409);

  // 9c. Wrong password rejected and recorded in login_history
  const badLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    json: { identifier: 'lina.sok@example.com', password: 'WrongPassword!' },
  });
  assert.equal(badLogin.status, 401);

  // 9d. Customer cannot access admin routes (RBAC)
  const forbiddenAdmin = await apiFetch('/api/admin/dashboard', {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(forbiddenAdmin.status, 403);

  // 9e. Update profile & default shipping address
  const profRes = await apiFetch('/api/auth/profile', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${customerToken}` },
    json: {
      full_name: 'Lina Sokha',
      default_province: 'Phnom Penh',
      default_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 3',
        street: 'House 22, St 302',
      },
    },
  });
  assert.equal(profRes.status, 200);
  assert.equal(profRes.data.customer.full_name, 'Lina Sokha');

  // 9f. Place order while signed in -> linked to customer account (no duplicate created)
  const orderRes = await apiFetch('/api/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${customerToken}` },
    json: {
      customer_name: 'Lina Sokha',
      customer_phone: '015 777 888',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 3',
        street: 'House 22, St 302',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(orderRes.status, 201);
  assert.equal(orderRes.data.order.customer_id, customerId);

  // 9g. Fetch customer's own order history & login history
  const myOrders = await apiFetch('/api/auth/my-orders', {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(myOrders.status, 200);
  assert.equal(myOrders.data.orders.length, 1);

  const histRes = await apiFetch('/api/auth/login-history', {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(histRes.status, 200);
  assert.ok(histRes.data.history.length >= 2); // register success + failed login

  // 9h. Logout revokes session immediately in DB
  const logoutRes = await apiFetch('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(logoutRes.status, 200);

  const afterLogout = await apiFetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(afterLogout.status, 401, 'Revoked session token must be rejected immediately');

  // 9i. Sign back in via phone number, then test Admin suspending the account
  const reLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    json: { identifier: '015 777 888', password: 'Password123!' },
  });
  assert.equal(reLogin.status, 200);
  customerToken = reLogin.data.token;

  const suspendRes = await apiFetch(`/api/admin/customers/${customerId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { account_status: 'suspended' },
  });
  assert.equal(suspendRes.status, 200);
  assert.equal(suspendRes.data.customer.account_status, 'suspended');

  // Suspended customer's active session is revoked & login is blocked
  const blockedMe = await apiFetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(blockedMe.status, 401);

  const blockedLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    json: { identifier: 'lina.sok@example.com', password: 'Password123!' },
  });
  assert.equal(blockedLogin.status, 403);
});

test('10. Telegram Mini App HMAC-SHA256 Auth, Deduplication, Auto-Linked Checkout, Bot Commands & Notification Toggles', async () => {
  const { createSignedInitData } = require('../src/utils/telegramInitData');
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const prod = seededProducts[0];
  const zone = seededZones[0];

  // 10a. Tampered initData must be rejected with 401
  const validInit = createSignedInitData(
    { id: 91020304, first_name: 'Bopha', last_name: 'Chea', username: 'bopha_tg' },
    botToken
  );
  const tamperedInit = validInit.replace('bopha_tg', 'hacker_tg');
  const tamperedRes = await apiFetch('/api/auth/telegram-miniapp', {
    method: 'POST',
    json: { initData: tamperedInit },
  });
  assert.equal(tamperedRes.status, 401, 'Tampered Telegram initData must be rejected');

  // 10b. Expired initData (older than 24h) must be rejected with 401
  const expiredInit = createSignedInitData(
    { id: 91020304, first_name: 'Bopha', username: 'bopha_tg' },
    botToken,
    Math.floor(Date.now() / 1000) - 90000
  );
  const expiredRes = await apiFetch('/api/auth/telegram-miniapp', {
    method: 'POST',
    json: { initData: expiredInit },
  });
  assert.equal(expiredRes.status, 401, 'Expired Telegram initData must be rejected');

  // 10c. Valid signed initData creates customer & issues verified session
  const tgAuth1 = await apiFetch('/api/auth/telegram-miniapp', {
    method: 'POST',
    json: { initData: validInit },
  });
  assert.equal(tgAuth1.status, 200, JSON.stringify(tgAuth1.data));
  assert.equal(tgAuth1.data.is_new_account, true);
  assert.equal(tgAuth1.data.customer.telegram_username, 'bopha_tg');
  const tgCustomerId = tgAuth1.data.customer.id;
  const tgToken = tgAuth1.data.token;

  // 10d. Repeating Mini App login MUST NOT create a duplicate customer account
  const tgAuth2 = await apiFetch('/api/auth/telegram-miniapp', {
    method: 'POST',
    json: { initData: validInit },
  });
  assert.equal(tgAuth2.status, 200);
  assert.equal(tgAuth2.data.is_new_account, false);
  assert.equal(tgAuth2.data.customer.id, tgCustomerId, 'Must never create duplicate Telegram customer accounts');

  // 10e. Mini App checkout automatically links Telegram updates & sends customer order card
  mockTg.resetCalls();
  const miniAppOrder = await apiFetch('/api/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tgToken}` },
    json: {
      customer_name: 'Bopha Chea',
      customer_phone: '016 555 444',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Tuol Kouk',
        commune: 'Boeung Kak 1',
        village: 'Phum 2',
        street: 'House 10, St 289',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(miniAppOrder.status, 201);
  assert.equal(miniAppOrder.data.telegram_connected, true, 'Mini App order should auto-connect Telegram updates');
  assert.ok(
    mockTg.calls.some(
      (c) =>
        (c.isMultipart && String(c.rawText || '').includes('91020304')) ||
        Number(c.body?.chat_id) === 91020304
    ),
    'Mini App customer should receive instant Telegram order confirmation with product photo'
  );

  // 10f. Bot commands (/start, /shop, /orders, /help) via webhook
  for (const cmd of ['/start', '/shop', '/orders', '/help']) {
    mockTg.resetCalls();
    const cmdRes = await sendWebhook({
      update_id: 9000 + Math.floor(Math.random() * 1000),
      message: {
        chat: { id: 91020304, type: 'private' },
        from: { id: 91020304, first_name: 'Bopha', username: 'bopha_tg' },
        text: cmd,
      },
    });
    assert.equal(cmdRes.status, 200);
    assert.equal(cmdRes.data.handled, 'bot_command');
    assert.ok(
      mockTg.calls.some((c) => c.method === 'sendMessage' && Number(c.body.chat_id) === 91020304),
      `Bot command ${cmd} should reply to customer`
    );
  }

  // 10g. Admin notification toggle disables registration alerts when turned off
  const toggleRes = await apiFetch('/api/admin/settings', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { settings: { notify_on_registration: 'false', mini_app_url: 'https://june-skincare.vercel.app' } },
  });
  assert.equal(toggleRes.status, 200);
  assert.equal(toggleRes.data.settings.notify_on_registration, 'false');

  mockTg.resetCalls();
  const silentReg = await apiFetch('/api/auth/register', {
    method: 'POST',
    json: {
      full_name: 'Silent User',
      email: 'silent@example.com',
      phone: '017 111 222',
      password: 'Password123!',
    },
  });
  assert.equal(silentReg.status, 201);
  assert.equal(
    mockTg.calls.some((c) => String(c.body.text || '').includes('NEW CUSTOMER REGISTERED')),
    false,
    'Registration Telegram alert must be skipped when disabled in admin settings'
  );
});

test('11. Admin Customer Edit/Delete/Force-Logout, Enhanced Payment Control & Clear Payment+Order History', async () => {
  const prod = seededProducts[0];
  const zone = seededZones[0];

  // 11a. Register customer -> Admin edits customer & resets password -> login with new password works
  const reg = await apiFetch('/api/auth/register', {
    method: 'POST',
    json: {
      full_name: 'Ratha Test',
      email: 'ratha.control@example.com',
      phone: '018 444 555',
      password: 'OldPassword123!',
    },
  });
  assert.equal(reg.status, 201);
  const custId = reg.data.customer.id;
  const oldToken = reg.data.token;

  const editRes = await apiFetch(`/api/admin/customers/${custId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: {
      full_name: 'Ratha Updated',
      email: 'ratha.updated@example.com',
      phone: '018 444 556',
      default_province: 'Siem Reap',
      account_status: 'active',
      new_password: 'NewPassword999!',
    },
  });
  assert.equal(editRes.status, 200, JSON.stringify(editRes.data));
  assert.equal(editRes.data.customer.full_name, 'Ratha Updated');
  assert.equal(editRes.data.customer.email, 'ratha.updated@example.com');

  // Password reset revoked old session immediately
  const oldMe = await apiFetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${oldToken}` },
  });
  assert.equal(oldMe.status, 401);

  // Login with new password succeeds
  const newLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    json: { identifier: 'ratha.updated@example.com', password: 'NewPassword999!' },
  });
  assert.equal(newLogin.status, 200);
  const freshToken = newLogin.data.token;

  // 11b. Admin force-logout (revoke sessions)
  const revokeRes = await apiFetch(`/api/admin/customers/${custId}/revoke-sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(revokeRes.status, 200);
  assert.ok(revokeRes.data.revoked_count >= 1);

  const afterRevoke = await apiFetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${freshToken}` },
  });
  assert.equal(afterRevoke.status, 401);

  // 11c. Admin delete customer safely
  const delRes = await apiFetch(`/api/admin/customers/${custId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.ok, true);

  // 11d. Enhanced payment control: verify KHQR + edit transaction ref + auto-confirm pending order
  const khqrOrder = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Dara PayControl',
      customer_phone: '012 888 777',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 1',
        street: 'St 306',
      },
      payment_method: 'KHQR',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(khqrOrder.status, 201);
  const payOrderId = khqrOrder.data.order.id;

  const payReview = await apiFetch(`/api/admin/payments/${payOrderId}/review`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: {
      status: 'verified',
      transaction_reference: 'ABA-CTRL-2026',
      note: 'Checked in ABA Merchant app',
      auto_confirm_order: true,
    },
  });
  assert.equal(payReview.status, 200);
  assert.equal(payReview.data.order.payment_status, 'verified');
  assert.equal(payReview.data.order.order_status, 'confirmed');

  const payList = await apiFetch('/api/admin/payments', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(payList.status, 200);
  assert.ok(payList.data.summary);
  assert.ok(payList.data.summary.collected_total > 0);

  // 11e. Clear BOTH Payment & Order History for a past month after generating Excel report
  // Backdate this verified order + payment to 2 months ago
  const now = new Date();
  const twoMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 12, 9, 0, 0));
  const twoMonthsKey = `${twoMonthsAgo.getUTCFullYear()}-${String(twoMonthsAgo.getUTCMonth() + 1).padStart(2, '0')}`;
  await query(`UPDATE orders SET created_at = $1 WHERE id = $2`, [twoMonthsAgo.toISOString(), payOrderId]);
  await query(`UPDATE payments SET created_at = $1, verified_at = $1 WHERE order_id = $2`, [
    twoMonthsAgo.toISOString(),
    payOrderId,
  ]);

  const prodCountBefore = (await query(`SELECT COUNT(*)::int AS cnt FROM products`)).rows[0].cnt;
  const custCountBefore = (await query(`SELECT COUNT(*)::int AS cnt FROM customers`)).rows[0].cnt;

  const prevClear = await apiFetch('/api/admin/reports/clear-history/preview', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { month: twoMonthsKey, clearOrders: true },
  });
  assert.equal(prevClear.status, 200);
  assert.equal(prevClear.data.orders_to_clear, 1);
  assert.equal(prevClear.data.payments_to_clear, 1);

  const clearBoth = await apiFetch('/api/admin/reports/clear-history', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    json: { month: twoMonthsKey, clearOrders: true },
  });
  assert.equal(clearBoth.status, 200, JSON.stringify(clearBoth.data));
  assert.equal(clearBoth.data.cleared_orders_count, 1);
  assert.equal(clearBoth.data.cleared_payments_count, 1);

  // Order & payment from 2 months ago are gone, while products & customers are 100% untouched!
  const deletedOrderCheck = await query(`SELECT id FROM orders WHERE id = $1`, [payOrderId]);
  assert.equal(deletedOrderCheck.rows.length, 0);

  const prodCountAfter = (await query(`SELECT COUNT(*)::int AS cnt FROM products`)).rows[0].cnt;
  const custCountAfter = (await query(`SELECT COUNT(*)::int AS cnt FROM customers`)).rows[0].cnt;
  assert.equal(prodCountAfter, prodCountBefore, 'Products must NEVER be deleted by Clear History');
  assert.equal(custCountAfter, custCountBefore, 'Customers must NEVER be deleted by Clear History');
});

test('12. Fast /api/ping Keep-Alive & Real-Time SSE Live Updates Stream', async () => {
  // 12a. Fast zero-DB ping endpoint
  const pingRes = await apiFetch('/api/ping');
  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.data.ok, true);

  // 12b. Unauthorized SSE stream rejected
  const unauthStream = await apiFetch('/api/realtime/events?scope=admin');
  assert.equal(unauthStream.status, 401);

  // 12c. Authorized Admin SSE stream receives live order_created event immediately
  const prod = seededProducts[0];
  const zone = seededZones[0];
  const ac = new AbortController();
  const sseRes = await fetch(
    `${apiBaseUrl}/api/realtime/events?scope=admin&token=${encodeURIComponent(adminToken)}`,
    { signal: ac.signal }
  );
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);

  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let receivedText = '';

  // Read initial "connected" event
  const firstChunk = await reader.read();
  receivedText += decoder.decode(firstChunk.value || new Uint8Array(), { stream: true });
  assert.ok(receivedText.includes('event: connected'), 'SSE stream should emit connected event');

  // Place a new order and verify SSE stream receives order_created immediately without polling
  const ordRes = await apiFetch('/api/orders', {
    method: 'POST',
    json: {
      customer_name: 'Srey LiveTest',
      customer_phone: '012 765 432',
      delivery_zone_id: zone.id,
      delivery_address: {
        province: 'Phnom Penh',
        district: 'Chamkar Mon',
        commune: 'BKK1',
        village: 'Phum 1',
        street: 'St 310',
      },
      payment_method: 'COD',
      items: [{ product_id: prod.id, quantity: 1 }],
    },
  });
  assert.equal(ordRes.status, 201);

  const secondChunk = await reader.read();
  receivedText += decoder.decode(secondChunk.value || new Uint8Array(), { stream: true });
  ac.abort();
  realtimeService.closeAllStreams();

  assert.ok(
    receivedText.includes('event: order_created') &&
      receivedText.includes(ordRes.data.order.order_number),
    'Admin SSE stream must receive instant order_created event for new orders'
  );
});
