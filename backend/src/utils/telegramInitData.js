const crypto = require('crypto');

/**
 * Official Telegram Mini App (WebApp) initData cryptographic verifier.
 * Reference: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * NEVER trust Telegram user info sent directly from the frontend without verifying
 * the HMAC-SHA256 signature computed with the backend's private TELEGRAM_BOT_TOKEN.
 */
function verifyTelegramInitData(initDataRaw, botToken, { maxAgeSeconds = 86400 } = {}) {
  if (!initDataRaw || typeof initDataRaw !== 'string') {
    return { valid: false, error: 'Missing Telegram initData.' };
  }
  if (!botToken || typeof botToken !== 'string') {
    return { valid: false, error: 'Telegram bot token is not configured on the server.' };
  }

  const params = new URLSearchParams(initDataRaw);
  const providedHash = params.get('hash');
  if (!providedHash || !/^[a-f0-9]{64}$/i.test(providedHash)) {
    return { valid: false, error: 'Missing or malformed Telegram signature hash.' };
  }

  // Build data_check_string from all fields except 'hash', sorted alphabetically by key
  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push([key, value]);
  }
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  // secret_key = HMAC_SHA256(key="WebAppData", msg=botToken)
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  // expected_hash = HMAC_SHA256(key=secret_key, msg=data_check_string)
  const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const providedBuf = Buffer.from(providedHash.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHash.toLowerCase(), 'hex');

  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, error: 'Invalid Telegram initData signature.' };
  }

  // Validate auth_date freshness to prevent replay attacks
  const authDateSec = Number(params.get('auth_date') || 0);
  if (!authDateSec || Number.isNaN(authDateSec)) {
    return { valid: false, error: 'Missing Telegram auth_date.' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (maxAgeSeconds > 0 && nowSec - authDateSec > maxAgeSeconds) {
    return { valid: false, error: 'Telegram session data has expired. Please reopen the Mini App.' };
  }
  // Reject far-future timestamps (>5 min clock skew)
  if (authDateSec - nowSec > 300) {
    return { valid: false, error: 'Invalid Telegram auth_date timestamp.' };
  }

  let user = null;
  const userJson = params.get('user');
  if (userJson) {
    try {
      user = JSON.parse(userJson);
    } catch (_) {
      return { valid: false, error: 'Malformed Telegram user payload.' };
    }
  }

  if (!user || !user.id) {
    return { valid: false, error: 'Telegram user information is missing from initData.' };
  }

  return {
    valid: true,
    authDate: authDateSec,
    queryId: params.get('query_id') || null,
    startParam: params.get('start_param') || null,
    user: {
      id: Number(user.id),
      first_name: String(user.first_name || '').trim(),
      last_name: String(user.last_name || '').trim(),
      username: user.username ? String(user.username).trim() : null,
      language_code: user.language_code ? String(user.language_code).trim() : null,
      photo_url: user.photo_url ? String(user.photo_url).trim() : null,
    },
  };
}

/**
 * Helper to construct a properly signed Telegram initData string (used in automated tests).
 */
function createSignedInitData(userObj, botToken, authDateSec = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDateSec));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));

  const pairs = [];
  for (const [k, v] of params.entries()) pairs.push([k, v]);
  pairs.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

module.exports = {
  verifyTelegramInitData,
  createSignedInitData,
};
