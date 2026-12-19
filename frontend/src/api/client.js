import axios from 'axios';

export const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const ASSET_ORIGIN = API_BASE.startsWith('http')
  ? API_BASE.replace(/\/api$/, '')
  : '';

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 45000, // Generous timeout so Render free-tier wake-ups never fail prematurely
});

// Attach Admin JWT for /admin endpoints and Customer JWT for /auth & /orders endpoints
api.interceptors.request.use((config) => {
  const url = config.url || '';
  if (url.startsWith('/admin')) {
    const adminToken = localStorage.getItem('june_admin_token');
    if (adminToken) {
      config.headers.Authorization = `Bearer ${adminToken}`;
    }
  } else if (url.startsWith('/auth') || url.startsWith('/orders')) {
    const customerToken = localStorage.getItem('june_customer_token');
    if (customerToken) {
      config.headers.Authorization = `Bearer ${customerToken}`;
    }
  }
  return config;
});

// Automatic single retry for idempotent GET requests during free-tier cold start (502/503/504/network)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const cfg = error?.config;
    const status = error?.response?.status;
    const isRetryable =
      cfg &&
      String(cfg.method || 'get').toLowerCase() === 'get' &&
      !cfg._retriedOnce &&
      (!error.response || [502, 503, 504].includes(status));

    if (isRetryable) {
      cfg._retriedOnce = true;
      await new Promise((r) => setTimeout(r, 1800));
      return api(cfg);
    }
    return Promise.reject(error);
  }
);

// Lightweight sessionStorage cache for instant page switches (stale-while-revalidate)
export function readCache(key, maxAgeMs = 120000) {
  try {
    const raw = sessionStorage.getItem(`june_cache_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - parsed.ts > maxAgeMs) return null;
    return parsed.data;
  } catch (_) {
    return null;
  }
}

export function writeCache(key, data) {
  try {
    sessionStorage.setItem(`june_cache_${key}`, JSON.stringify({ ts: Date.now(), data }));
  } catch (_) {
    // Ignore storage quota issues
  }
}

export function resolveAssetUrl(url) {
  if (!url) return '/images/cleanser.jpg';
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/images/')) return url;
  if (url.startsWith('/uploads/seed/')) {
    return ASSET_ORIGIN ? `${ASSET_ORIGIN}${url}` : url;
  }
  if (url.startsWith('/uploads/') || url.startsWith('/api/')) {
    return `${ASSET_ORIGIN}${url}`;
  }
  return url;
}

export function formatPrice(val) {
  const num = Number(val || 0);
  return `$${num.toFixed(2)}`;
}

export function getApiError(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.error || err?.message || fallback;
}
