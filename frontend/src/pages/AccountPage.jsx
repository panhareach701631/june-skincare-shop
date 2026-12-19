import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  Package,
  User,
  Shield,
  LogOut,
  Send,
  ExternalLink,
  CheckCircle2,
  Clock,
  Truck,
  XCircle,
  Save,
  ShoppingBag,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../api/client';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { useToast } from '../context/ToastContext';
import { useLiveSync } from '../hooks/useLiveSync';
import LiveRefreshBar from '../components/common/LiveRefreshBar';
import PageTransition from '../components/common/PageTransition';

const PROCESS_STEPS = [
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'processing', label: 'Processing' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Completed' },
];

const STATUS_BADGE = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-blue-50 text-blue-800 border-blue-200',
  processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  shipped: 'bg-purple-50 text-purple-800 border-purple-200',
  delivered: 'bg-[#DCE8DC] text-[#284730] border-[#BBD0BB]',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  cancelled: 'bg-stone-100 text-stone-700 border-stone-200',
};

function getStepIndex(status) {
  const idx = PROCESS_STEPS.findIndex((s) => s.key === status);
  return idx === -1 ? 0 : idx;
}

export default function AccountPage() {
  const navigate = useNavigate();
  const {
    customer,
    loading,
    isTelegramMiniApp,
    updateProfile,
    logout,
    logoutAll,
  } = useCustomerAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [profileForm, setProfileForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    province: '',
    district: '',
    commune: '',
    village: '',
    street: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!customer) return;
    const addr = customer.default_address || {};
    setProfileForm({
      full_name: customer.full_name || '',
      phone: customer.phone && !String(customer.phone).startsWith('tg_') ? customer.phone : '',
      email: customer.email || '',
      province: addr.province || customer.default_province || '',
      district: addr.district || '',
      commune: addr.commune || '',
      village: addr.village || '',
      street: addr.street || '',
    });
  }, [customer]);

  const loadMyOrders = useCallback(
    async ({ silent = false } = {}) => {
      if (!customer) return;
      if (!silent) setOrdersLoading(true);
      try {
        const { data } = await api.get('/auth/my-orders');
        setOrders(data.orders || []);
      } catch (_) {
        // noop
      } finally {
        if (!silent) setOrdersLoading(false);
      }
    },
    [customer]
  );

  useEffect(() => {
    loadMyOrders();
  }, [loadMyOrders]);

  const { isLive, lastUpdated, refreshing, triggerRefresh } = useLiveSync({
    scope: 'customer',
    enabled: Boolean(customer),
    onSync: loadMyOrders,
    onEvent: (evt, payload) => {
      if (evt === 'order_updated' && payload?.order_number) {
        showToast(`Order #${payload.order_number} is now ${payload.order_status}!`);
      } else if (evt === 'payment_updated' && payload?.order_number) {
        showToast(`Payment for #${payload.order_number} updated to ${payload.payment_status}!`);
      }
    },
  });

  useEffect(() => {
    if (!customer || activeTab !== 'security') return;
    setHistoryLoading(true);
    api
      .get('/auth/login-history')
      .then(({ data }) => setHistory(data.history || []))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, [customer, activeTab]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="h-32 animate-pulse rounded-2xl bg-[#EFECE8]" />
        <div className="mt-4 h-64 animate-pulse rounded-2xl bg-[#EFECE8]" />
      </div>
    );
  }

  if (!customer) {
    return <Navigate to="/login" state={{ from: '/account' }} replace />;
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile({
        full_name: profileForm.full_name.trim(),
        phone: profileForm.phone.trim() || undefined,
        email: profileForm.email.trim() || undefined,
        default_province: profileForm.province.trim() || undefined,
        default_address: {
          province: profileForm.province.trim(),
          district: profileForm.district.trim(),
          commune: profileForm.commune.trim(),
          village: profileForm.village.trim(),
          street: profileForm.street.trim(),
        },
      });
      showToast('Profile and default shipping address updated.');
    } catch (err) {
      showToast(getApiError(err, 'Could not update profile.'), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    showToast('Signed out successfully.');
    navigate('/');
  };

  const handleSignOutAll = async () => {
    await logoutAll();
    showToast('Signed out from all devices.');
    navigate('/');
  };

  const displayPhone =
    customer.phone && !String(customer.phone).startsWith('tg_') ? customer.phone : 'Not added yet';

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-5xl overflow-x-hidden px-4 py-6 sm:px-6 sm:py-10">
        {/* Account Overview Header */}
        <div className="card-surface p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {customer.telegram_photo_url ? (
                <img
                  src={customer.telegram_photo_url}
                  alt={customer.full_name}
                  className="h-14 w-14 shrink-0 rounded-2xl object-cover border border-[#ECE4DF]"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#F3E9E5] font-display text-xl font-bold text-[#CE7B88]">
                  {(customer.full_name || 'J').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-display text-xl font-bold text-[#333A34] sm:text-2xl">
                    {customer.full_name}
                  </h1>
                  {(isTelegramMiniApp || customer.telegram_user_id) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#DCE8DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#284730]">
                      <Send className="h-3 w-3" />
                      Telegram Linked
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-[#77716F] sm:text-sm">
                  {customer.email || (customer.telegram_username ? `@${customer.telegram_username}` : displayPhone)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
              <div className="rounded-xl bg-[#F8F6F0] px-3.5 py-2 text-center">
                <p className="text-[11px] font-medium text-[#77716F]">Total Orders</p>
                <p className="font-display text-base font-bold text-[#333A34]">
                  {customer.total_orders || orders.length}
                </p>
              </div>
              <div className="rounded-xl bg-[#F8F6F0] px-3.5 py-2 text-center">
                <p className="text-[11px] font-medium text-[#77716F]">Total Spent</p>
                <p className="font-display text-base font-bold text-[#CE7B88]">
                  {formatPrice(customer.total_spent || 0)}
                </p>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-5 flex gap-2 overflow-x-auto border-t border-[#F3E9E5] pt-4">
            {[
              { id: 'orders', label: 'My Orders', icon: Package },
              { id: 'profile', label: 'Profile & Address', icon: User },
              { id: 'security', label: 'Login History', icon: Shield },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`tap-scale inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
                    isActive
                      ? 'bg-[#D17E8A] text-white'
                      : 'bg-[#F8F6F0] text-[#333A34] hover:bg-[#F3E9E5]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: MY ORDERS & PROCESS TRACKING */}
        {activeTab === 'orders' && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#77716F]">
                Live order updates sync automatically — no refresh needed.
              </p>
              <LiveRefreshBar
                variant="store"
                isLive={isLive}
                refreshing={refreshing}
                lastUpdated={lastUpdated}
                onRefresh={triggerRefresh}
              />
            </div>
            {ordersLoading ? (
              <div className="space-y-3">
                <div className="h-36 animate-pulse rounded-2xl bg-white" />
                <div className="h-36 animate-pulse rounded-2xl bg-white" />
              </div>
            ) : orders.length === 0 ? (
              <div className="card-surface p-10 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3E9E5] text-[#CE7B88]">
                  <ShoppingBag className="h-6 w-6" />
                </div>
                <h2 className="font-display text-lg font-bold text-[#333A34]">No orders yet</h2>
                <p className="mt-1 text-sm text-[#77716F]">
                  Explore our skincare essentials and place your first order.
                </p>
                <Link to="/shop" className="btn-primary mt-5">
                  Browse Skincare Shop
                </Link>
              </div>
            ) : (
              orders.map((order) => {
                const isClosed = ['cancelled', 'rejected'].includes(order.order_status);
                const activeStep = getStepIndex(order.order_status);
                return (
                  <div key={order.id} className="card-surface overflow-hidden p-4 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#F3E9E5] pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-base font-bold text-[#333A34] sm:text-lg">
                            #{order.order_number}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                              STATUS_BADGE[order.order_status] || STATUS_BADGE.pending
                            }`}
                          >
                            {order.order_status === 'delivered' ? 'Completed' : order.order_status}
                          </span>
                          <span className="rounded-full bg-[#F8F6F0] px-2.5 py-0.5 text-[11px] font-medium text-[#77716F]">
                            {order.payment_method} · {order.payment_status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#77716F]">
                          Placed on {new Date(order.created_at).toLocaleString()}
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="font-display text-lg font-bold text-[#CE7B88]">
                          {formatPrice(order.total)}
                        </p>
                        <Link
                          to={`/track?token=${encodeURIComponent(order.tracking_token)}`}
                          className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#333A34] hover:text-[#CE7B88]"
                        >
                          Track Details
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>

                    {/* Visual Step-by-Step Progress Bar */}
                    {isClosed ? (
                      <div className="mt-3.5 flex items-center gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                        <XCircle className="h-4 w-4 shrink-0" />
                        <span>
                          This order was {order.order_status}. Contact our team if you need help.
                        </span>
                      </div>
                    ) : (
                      <div className="mt-4">
                        <div className="grid grid-cols-5 gap-1">
                          {PROCESS_STEPS.map((step, index) => {
                            const done = index <= activeStep;
                            return (
                              <div key={step.key} className="flex flex-col items-center text-center">
                                <div
                                  className={`h-2 w-full rounded-full transition-colors ${
                                    done ? 'bg-[#3F6E4D]' : 'bg-[#ECE4DF]'
                                  }`}
                                />
                                <span
                                  className={`mt-1.5 text-[10px] font-semibold sm:text-xs ${
                                    done ? 'text-[#333A34]' : 'text-[#9E9895]'
                                  }`}
                                >
                                  {step.label}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Items preview */}
                    <div className="mt-4 space-y-2">
                      {(order.items || []).map((item, idx) => (
                        <div
                          key={`${order.id}-${idx}`}
                          className="flex items-center gap-3 rounded-xl bg-[#FAF8F5] p-2.5 text-xs sm:text-sm"
                        >
                          <img
                            src={resolveAssetUrl(item.product_image_url)}
                            alt={item.product_name}
                            className="h-11 w-11 shrink-0 rounded-lg border border-[#ECE4DF] bg-white object-contain p-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-[#333A34]">
                              {item.product_name}
                            </p>
                            <p className="text-[11px] text-[#77716F]">
                              Qty {item.quantity} × {formatPrice(item.unit_price)}
                            </p>
                          </div>
                          <span className="shrink-0 font-bold text-[#333A34]">
                            {formatPrice(item.line_total)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {order.tracking_reference && (
                      <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#DCE8DC]/50 px-3 py-2 text-xs text-[#284730]">
                        <Truck className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Tracking Ref: <strong>{order.tracking_reference}</strong>
                          {order.carrier ? ` (${order.carrier})` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: PROFILE & DEFAULT ADDRESS */}
        {activeTab === 'profile' && (
          <form onSubmit={handleSaveProfile} className="card-surface mt-5 p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold text-[#333A34]">
              Personal Info & Saved Shipping Address
            </h2>
            <p className="mt-0.5 text-xs text-[#77716F]">
              Your saved details automatically pre-fill during checkout.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                  className="input-field"
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Phone Number
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  placeholder="012 345 678"
                  className="input-field"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Email Address
                </label>
                <input
                  type="email"
                  value={profileForm.email}
                  onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                  placeholder="you@example.com"
                  className="input-field"
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Province / City
                </label>
                <input
                  type="text"
                  value={profileForm.province}
                  onChange={(e) => setProfileForm({ ...profileForm, province: e.target.value })}
                  placeholder="Phnom Penh"
                  className="input-field"
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  District / Khan
                </label>
                <input
                  type="text"
                  value={profileForm.district}
                  onChange={(e) => setProfileForm({ ...profileForm, district: e.target.value })}
                  placeholder="Chamkar Mon"
                  className="input-field"
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Commune / Sangkat
                </label>
                <input
                  type="text"
                  value={profileForm.commune}
                  onChange={(e) => setProfileForm({ ...profileForm, commune: e.target.value })}
                  placeholder="Boeung Keng Kang 1"
                  className="input-field"
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Village / Phum
                </label>
                <input
                  type="text"
                  value={profileForm.village}
                  onChange={(e) => setProfileForm({ ...profileForm, village: e.target.value })}
                  placeholder="Phum 2"
                  className="input-field"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                  Street / House Number
                </label>
                <input
                  type="text"
                  value={profileForm.street}
                  onChange={(e) => setProfileForm({ ...profileForm, street: e.target.value })}
                  placeholder="House 18, Street 310"
                  className="input-field"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="tap-scale inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#D17E8A] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#BF6C78] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: SECURITY & LOGIN HISTORY */}
        {activeTab === 'security' && (
          <div className="mt-5 space-y-4">
            <div className="card-surface p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#333A34]">
                    Account Sessions
                  </h2>
                  <p className="text-xs text-[#77716F]">
                    Sign out securely from this browser or revoke all active sessions.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="tap-scale inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#ECE4DF] bg-white px-4 py-2 text-xs font-semibold text-[#333A34] hover:bg-[#F3E9E5]"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOutAll}
                    className="tap-scale inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Shield className="h-4 w-4" />
                    Sign Out All Devices
                  </button>
                </div>
              </div>
            </div>

            <div className="card-surface p-5 sm:p-6">
              <h3 className="font-display text-base font-bold text-[#333A34]">
                Recent Login Activity
              </h3>
              {historyLoading ? (
                <div className="mt-4 h-24 animate-pulse rounded-xl bg-[#F8F6F0]" />
              ) : history.length === 0 ? (
                <p className="mt-3 text-xs text-[#77716F]">No login records yet.</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {history.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3E9E5] bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        {entry.status === 'success' ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3F6E4D]" />
                        ) : (
                          <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                        )}
                        <div>
                          <p className="font-semibold text-[#333A34]">
                            {entry.auth_method === 'telegram_mini_app' || entry.auth_method === 'telegram_miniapp'
                              ? 'Telegram Mini App Sign-In'
                              : 'Email / Phone Password Sign-In'}
                          </p>
                          <p className="text-[11px] text-[#77716F]">
                            {new Date(entry.created_at).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          entry.status === 'success'
                            ? 'bg-[#DCE8DC] text-[#284730]'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
