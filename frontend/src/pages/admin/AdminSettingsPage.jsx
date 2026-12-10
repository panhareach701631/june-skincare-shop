import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save, Upload, RefreshCw, Shield, Truck, Send, ArrowRight } from 'lucide-react';
import { api, getApiError, resolveAssetUrl } from '../../api/client';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

export default function AdminSettingsPage() {
  const { refreshSettings } = useSettings();
  const { showToast } = useToast();
  const [form, setForm] = useState({});
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [setRes, auditRes] = await Promise.all([
        api.get('/admin/settings'),
        api.get('/admin/settings/audit-logs'),
      ]);
      setForm(setRes.data.settings || {});
      setAuditLogs(auditRes.data.logs || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load settings.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!String(form.shop_name || '').trim()) {
      showToast('Shop name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.put('/admin/settings', { settings: form });
      await refreshSettings();
      showToast('Shop settings saved.');
      loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Failed to save settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (target, file) => {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('image', file);
      const { data } = await api.post(`/admin/settings/upload/${target}`, fd);
      setForm((prev) => ({ ...prev, [data.key]: data.url }));
      await refreshSettings();
      showToast(`${target.toUpperCase()} image updated.`);
    } catch (err) {
      showToast(getApiError(err, `Failed to upload ${target} image.`), 'error');
    }
  };

  const handleRetryAllTelegram = async () => {
    setRetrying(true);
    try {
      const { data } = await api.post('/admin/settings/telegram/retry-failed');
      showToast(
        `Retried ${data.attempted} failed Telegram message(s) (${data.succeeded} sent).`,
        'info'
      );
    } catch (err) {
      showToast(getApiError(err, 'Telegram retry failed.'), 'error');
    } finally {
      setRetrying(false);
    }
  };

  if (loading) {
    return <div className="admin-card p-8 text-center text-sm text-[#647268]">Loading settings...</div>;
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
          Shop Settings
        </h1>
        <p className="text-xs text-[#647268] sm:text-sm">
          Store details, KHQR payment image, delivery fee shortcut, and Telegram bot integration.
        </p>
      </div>

      {/* Quick Delivery Fees Banner */}
      <Link
        to="/admin/delivery"
        className="tap-scale admin-card flex items-center justify-between gap-3 p-4 hover:border-[#BBD5C0]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E5F0E7] text-[#213D29]">
            <Truck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-[#1F2922]">Configure Delivery Zones & Fees</p>
            <p className="text-xs text-[#647268]">
              Edit province delivery rates and free-shipping thresholds
            </p>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-[#3F6E4D]" />
      </Link>

      <form onSubmit={handleSave} className="grid gap-5 lg:grid-cols-12">
        {/* Shop Details & Telegram */}
        <div className="admin-card space-y-4 p-4 sm:p-6 lg:col-span-7">
          <h2 className="font-display text-base font-bold text-[#1F2922] sm:text-lg">
            Store & Telegram Details
          </h2>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Shop Name *
              </label>
              <input
                required
                type="text"
                value={form.shop_name || ''}
                onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Store Phone
              </label>
              <input
                type="tel"
                value={form.shop_phone || ''}
                onChange={(e) => setForm({ ...form, shop_phone: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Contact Email
              </label>
              <input
                type="email"
                value={form.shop_email || ''}
                onChange={(e) => setForm({ ...form, shop_email: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Business Hours
              </label>
              <input
                type="text"
                value={form.shop_hours || ''}
                onChange={(e) => setForm({ ...form, shop_hours: e.target.value })}
                className="admin-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
              Store Address
            </label>
            <input
              type="text"
              value={form.shop_address || ''}
              onChange={(e) => setForm({ ...form, shop_address: e.target.value })}
              className="admin-input"
            />
          </div>

          {/* Telegram Bot Integration Box */}
          <div className="rounded-2xl border border-[#DCE6DE] bg-[#F5FAF6] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#213D29]">
                <Send className="h-3.5 w-3.5 text-[#3F6E4D]" />
                Telegram Bot Integration
              </p>
              <button
                type="button"
                onClick={handleRetryAllTelegram}
                disabled={retrying}
                className="admin-btn-secondary min-h-[34px] px-3 py-1 text-xs"
              >
                <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                Retry Failed Queue
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  Bot Username (without @)
                </label>
                <input
                  type="text"
                  value={form.telegram_bot_username || ''}
                  onChange={(e) =>
                    setForm({ ...form, telegram_bot_username: e.target.value.replace(/^@/, '') })
                  }
                  placeholder="JuneSkinCareShopBot"
                  className="admin-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  Public Telegram Link
                </label>
                <input
                  type="text"
                  value={form.social_telegram || ''}
                  onChange={(e) => setForm({ ...form, social_telegram: e.target.value })}
                  className="admin-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  Telegram Mini App URL (HTTPS)
                </label>
                <input
                  type="url"
                  value={form.mini_app_url || ''}
                  onChange={(e) => setForm({ ...form, mini_app_url: e.target.value })}
                  placeholder="https://your-shop.vercel.app"
                  className="admin-input"
                />
                <p className="mt-1 text-[11px] text-[#647268]">
                  Used by the bot&apos;s &quot;Open June Skincare Shop&quot; Mini App button on /start and /shop.
                </p>
              </div>
            </div>

            {/* Admin-Managed Telegram Notification Toggles */}
            <div className="mt-4 space-y-2 border-t border-[#DCE6DE] pt-3.5">
              <p className="text-xs font-bold text-[#213D29]">Automated Telegram Notifications</p>
              {[
                {
                  key: 'notify_on_new_order',
                  label: 'New Order Alerts',
                  desc: 'Send order details & action buttons to the Admin Telegram group',
                },
                {
                  key: 'notify_on_payment_proof',
                  label: 'KHQR Payment Proof Alerts',
                  desc: 'Notify admins when a customer uploads a KHQR transfer receipt',
                },
                {
                  key: 'notify_on_status_change',
                  label: 'Customer Status Updates',
                  desc: 'Send confirmation, processing, shipped & delivered updates to customers',
                },
                {
                  key: 'notify_on_registration',
                  label: 'New Account Registration Alerts',
                  desc: 'Notify admins when a new customer registers or signs in via Mini App',
                },
              ].map((item) => {
                const enabled = String(form[item.key] ?? 'true').toLowerCase() !== 'false';
                return (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-white px-3 py-2.5 border border-[#E4ECE6]"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1F2922]">{item.label}</p>
                      <p className="text-[11px] text-[#647268]">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) =>
                        setForm({ ...form, [item.key]: e.target.checked ? 'true' : 'false' })
                      }
                      className="h-4 w-4 shrink-0 accent-[#3F6E4D]"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* KHQR Text Settings */}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                KHQR Account Name
              </label>
              <input
                type="text"
                value={form.khqr_account_name || ''}
                onChange={(e) => setForm({ ...form, khqr_account_name: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                KHQR Checkout Instructions
              </label>
              <textarea
                rows={2}
                value={form.khqr_instructions || ''}
                onChange={(e) => setForm({ ...form, khqr_instructions: e.target.value })}
                className="admin-input"
              />
            </div>
          </div>

          <button type="submit" disabled={saving} className="admin-btn-primary w-full sm:w-auto">
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>

        {/* KHQR Image & Logo Upload Column */}
        <div className="space-y-5 lg:col-span-5">
          <div className="admin-card p-4 sm:p-6">
            <h3 className="font-display text-base font-bold text-[#1F2922]">KHQR Payment Image</h3>
            <p className="mt-0.5 text-xs text-[#647268]">
              Shown to customers paying via KHQR transfer at checkout.
            </p>
            <img
              src={resolveAssetUrl(form.khqr_image_url)}
              alt="Shop KHQR"
              className="mx-auto my-4 max-h-52 rounded-2xl border border-[#E4ECE6] bg-white p-2 object-contain"
            />
            <label className="admin-btn-soft w-full cursor-pointer text-xs">
              <Upload className="h-3.5 w-3.5" />
              Upload KHQR Image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleUploadAsset('khqr', e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>

          <div className="admin-card p-4 sm:p-6">
            <h3 className="font-display text-base font-bold text-[#1F2922]">Shop Logo</h3>
            <p className="mt-0.5 text-xs text-[#647268]">
              Displayed in the storefront navigation header.
            </p>
            {form.shop_logo_url && (
              <img
                src={resolveAssetUrl(form.shop_logo_url)}
                alt="Shop logo"
                className="my-3 h-16 w-16 rounded-2xl border border-[#E4ECE6] object-cover"
              />
            )}
            <label className="admin-btn-secondary mt-3 w-full cursor-pointer text-xs">
              <Upload className="h-3.5 w-3.5" />
              Upload Logo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleUploadAsset('logo', e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </form>

      {/* Compact Responsive Activity / Audit Log */}
      <section className="admin-card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
          <Shield className="h-4 w-4 text-[#3F6E4D]" />
          <h2 className="font-display text-base font-bold text-[#1F2922]">
            Recent Admin & Telegram Activity
          </h2>
        </div>
        <div className="max-h-72 divide-y divide-[#E8EFE9] overflow-y-auto">
          {auditLogs.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#647268]">No activity logs yet.</p>
          ) : (
            auditLogs.slice(0, 30).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs sm:px-5"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[#1F2922]">
                    {log.actor_name || log.actor_id}
                  </span>
                  <span className="mx-1.5 text-[#647268]">•</span>
                  <span className="font-mono text-[#3F6E4D]">{log.action}</span>
                </div>
                <span className="text-[11px] text-[#647268]">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
