function formatCurrency(amount) {
  const num = Number(amount || 0);
  return `$${num.toFixed(2).replace(/\.00$/, '')}`;
}

function formatMoneyStrict(amount) {
  return `$${Number(amount || 0).toFixed(2)}`;
}

function escapeHtml(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function maskPhone(phone) {
  const clean = String(phone || '').trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)} *** ${clean.slice(-3)}`;
}

function formatAddressSummary(address) {
  if (!address) return '';
  const a = typeof address === 'string' ? safeJsonParse(address, {}) : address;
  const parts = [
    a.street,
    a.village,
    a.commune,
    a.district,
    a.province,
  ]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean);
  return parts.join(', ');
}

function maskAddressForPublicTracking(address) {
  const a = typeof address === 'string' ? safeJsonParse(address, {}) : (address || {});
  const parts = [a.commune, a.district, a.province]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean);
  return parts.join(', ') || 'Delivery address on file';
}

function safeJsonParse(str, fallback = null) {
  try {
    return JSON.parse(str);
  } catch (_) {
    return fallback;
  }
}

function slugify(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[\s\-().]/g, '').trim();
}

module.exports = {
  formatCurrency,
  formatMoneyStrict,
  escapeHtml,
  maskPhone,
  formatAddressSummary,
  maskAddressForPublicTracking,
  safeJsonParse,
  slugify,
  normalizePhone,
};
