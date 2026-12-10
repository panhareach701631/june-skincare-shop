/**
 * Safe wrapper around the official Telegram Mini App WebApp SDK (window.Telegram.WebApp).
 * IMPORTANT: Never trust initDataUnsafe for authentication. Always pass the raw initData string
 * to the backend (/api/auth/telegram-miniapp) for cryptographic HMAC-SHA256 verification.
 */

export function getTelegramWebApp() {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp || null;
}

export function getTelegramInitData() {
  const tg = getTelegramWebApp();
  if (!tg || typeof tg.initData !== 'string') return '';
  return tg.initData.trim();
}

export function isInsideTelegramMiniApp() {
  return getTelegramInitData().length > 0;
}

export function initTelegramMiniApp() {
  const tg = getTelegramWebApp();
  if (!tg) return false;
  try {
    tg.ready();
    if (typeof tg.expand === 'function') {
      tg.expand();
    }
    if (typeof tg.setHeaderColor === 'function') {
      tg.setHeaderColor('#F8F6F0');
    }
    if (typeof tg.setBackgroundColor === 'function') {
      tg.setBackgroundColor('#F8F6F0');
    }
    return isInsideTelegramMiniApp();
  } catch (_) {
    return false;
  }
}

export function bindTelegramBackButton(shouldShow, onBackClick) {
  const tg = getTelegramWebApp();
  if (!tg || !tg.BackButton || !isInsideTelegramMiniApp()) {
    return () => {};
  }

  try {
    if (shouldShow) {
      tg.BackButton.show();
      tg.BackButton.onClick(onBackClick);
    } else {
      tg.BackButton.hide();
    }
  } catch (_) {
    return () => {};
  }

  return () => {
    try {
      tg.BackButton.offClick(onBackClick);
    } catch (_) {
      // noop
    }
  };
}
