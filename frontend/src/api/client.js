import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const ASSET_ORIGIN = API_BASE.startsWith('http')
  ? API_BASE.replace(/\/api$/, '')
  : '';

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 20000,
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

export function resolveAssetUrl(url) {
  if (!url) return '/images/cleanser.jpg';
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/images/')) return url;
  if (url.startsWith('/uploads/seed/')) {
    // Seed images are bundled in both backend /uploads/seed and frontend /images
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
