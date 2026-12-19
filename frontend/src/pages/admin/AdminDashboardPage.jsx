import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Clock,
  DollarSign,
  AlertTriangle,
  Send,
  ArrowRight,
  RefreshCw,
  CreditCard,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useLiveSync } from '../../hooks/useLiveSync';
import LiveRefreshBar from '../../components/common/LiveRefreshBar';
import StatusBadge from '../../components/common/StatusBadge';
import { TableSkeleton } from '../../components/common/Skeletons';

function RevenueMiniChart({ series = [] }) {
  if (!series || series.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl bg-[#F7FAF8] text-xs text-[#647268]">
        Daily revenue bars will appear as orders come in.
      </div>
    );
  }

  const maxRev = Math.max(...series.map((d) => Number(d.revenue || 0)), 1);

  return (
    <div className="pt-2">
      <div className="flex h-40 items-end gap-1.5 sm:gap-2.5">
        {series.map((item) => {
          const heightPct = Math.max(8, Math.round((Number(item.revenue) / maxRev) * 100));
          const shortDate = item.day ? item.day.slice(5) : '';
          return (
            <div
              key={item.day}
              className="group flex h-full flex-1 flex-col items-center justify-end"
              title={`${item.day}: ${formatPrice(item.revenue)} (${item.orders} orders)`}
            >
              <span className="mb-1 hidden text-[10px] font-semibold text-[#3F6E4D] group-hover:block sm:block">
                {Number(item.revenue) > 0 ? `$${Math.round(item.revenue)}` : ''}
              </span>
              <div className="flex w-full flex-1 items-end justify-center">
                <div
                  style={{ height: `${heightPct}%` }}
                  className="w-full max-w-[34px] rounded-t-lg bg-[#BCE0C4] transition-colors group-hover:bg-[#3F6E4D]"
                />
              </div>
              <span className="mt-1.5 text-[10px] text-[#647268]">{shortDate}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/dashboard');
      setData(res.data);
    } catch (err) {
      if (!silent) setError(getApiError(err, 'Failed to load dashboard data.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const { isLive, lastUpdated, refreshing, triggerRefresh } = useLiveSync({
    scope: 'admin',
    onSync: loadDashboard,
    onEvent: (evt, payload) => {
      if (evt === 'order_created' && payload?.order_number) {
        showToast(`New order #${payload.order_number} received!`);
      } else if (evt === 'payment_submitted' && payload?.order_number) {
        showToast(`KHQR receipt submitted for #${payload.order_number}.`, 'info');
      }
    },
  });

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
        <TableSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-card p-6 text-center">
        <p className="text-sm font-medium text-red-600">{error}</p>
        <button type="button" onClick={loadDashboard} className="admin-btn-primary mt-4">
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      </div>
    );
  }

  const kpis = data?.kpis || {};
  const statCards = [
    {
      label: 'Total Revenue',
      value: formatPrice(kpis.total_sales),
      sub: `This month: ${formatPrice(kpis.monthly_revenue)}`,
      icon: DollarSign,
      to: '/admin/reports',
    },
    {
      label: 'Total Orders',
      value: kpis.total_orders ?? 0,
      sub: `${kpis.completed_orders ?? 0} delivered`,
      icon: ShoppingCart,
      to: '/admin/orders',
    },
    {
      label: 'Pending Orders',
      value: kpis.pending_orders ?? 0,
      sub: `${kpis.active_orders ?? 0} in progress`,
      icon: Clock,
      to: '/admin/orders?status=pending',
      highlight: (kpis.pending_orders || 0) > 0,
    },
    {
      label: 'Low Stock',
      value: kpis.low_stock_count ?? 0,
      sub: `${kpis.total_products ?? 0} active products`,
      icon: AlertTriangle,
      to: '/admin/inventory',
      highlight: (kpis.low_stock_count || 0) > 0,
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            Store Overview
          </h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Real-time revenue, orders, stock alerts, and Telegram connections.
          </p>
        </div>

        <LiveRefreshBar
          isLive={isLive}
          refreshing={refreshing}
          lastUpdated={lastUpdated}
          onRefresh={triggerRefresh}
        />
      </div>

      {/* Pending KHQR Payment Alert Banner */}
      {kpis.pending_payment_reviews > 0 && (
        <Link
          to="/admin/payments"
          className="tap-scale flex items-center justify-between gap-3 rounded-2xl border border-[#CBE0CF] bg-[#E5F0E7] px-4 py-3 text-xs font-semibold text-[#1D3B26] sm:text-sm"
        >
          <span className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 shrink-0 text-[#3F6E4D]" />
            {kpis.pending_payment_reviews} KHQR payment receipt{kpis.pending_payment_reviews > 1 ? 's' : ''} waiting for verification
          </span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Link>
      )}

      {/* 2-Column Statistics Grid on Mobile, 4-Column on Desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {statCards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.label}
              to={c.to}
              className="tap-scale admin-card flex flex-col justify-between p-4 transition-colors hover:border-[#BBD5C0]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#647268]">{c.label}</span>
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    c.highlight
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-[#E5F0E7] text-[#213D29]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3">
                <p className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
                  {c.value}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#647268]">{c.sub}</p>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Responsive Sales Chart + Low Stock Alerts */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="admin-card p-4 sm:p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#1F2922] sm:text-lg">
                Recent Sales (Last 14 Days)
              </h2>
              <p className="text-xs text-[#647268]">Completed & active order revenue</p>
            </div>
            <Link
              to="/admin/reports"
              className="text-xs font-semibold text-[#3F6E4D] hover:underline"
            >
              Full Reports
            </Link>
          </div>
          <RevenueMiniChart series={data?.sales_last_14_days || []} />
        </section>

        <section className="admin-card p-4 sm:p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#1F2922] sm:text-lg">
              Low Stock Alerts
            </h2>
            <Link
              to="/admin/inventory"
              className="text-xs font-semibold text-[#3F6E4D] hover:underline"
            >
              Manage Stock
            </Link>
          </div>

          {(data?.low_stock_alerts || []).length === 0 ? (
            <div className="rounded-xl bg-[#F7FAF8] p-6 text-center text-xs text-[#647268]">
              All active products have healthy stock levels.
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.low_stock_alerts.slice(0, 5).map((item) => (
                <Link
                  key={item.id}
                  to="/admin/inventory"
                  className="flex items-center gap-3 rounded-xl border border-[#E8EFE9] bg-[#F9FBF9] p-2.5 hover:border-[#BBD5C0]"
                >
                  <img
                    src={resolveAssetUrl(item.primary_image)}
                    alt={item.name}
                    className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#1F2922]">{item.name}</p>
                    <p className="text-[11px] text-[#647268]">SKU: {item.sku}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      Number(item.quantity) === 0
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.quantity} left
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Orders (Mobile Cards + Desktop Table) & Best Sellers */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="admin-card overflow-hidden lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
            <h2 className="font-display text-base font-bold text-[#1F2922] sm:text-lg">
              Recent Orders
            </h2>
            <Link
              to="/admin/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#3F6E4D] hover:underline"
            >
              View All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {(data?.recent_orders || []).length === 0 ? (
            <p className="p-8 text-center text-xs text-[#647268]">No orders placed yet.</p>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="divide-y divide-[#E8EFE9] md:hidden">
                {data.recent_orders.map((o) => (
                  <Link
                    key={o.id}
                    to="/admin/orders"
                    className="block space-y-2 p-4 active:bg-[#F3F8F4]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold text-[#1F2922]">
                        #{o.order_number}
                      </span>
                      <span className="text-sm font-bold text-[#1F2922]">
                        {formatPrice(o.total)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#647268]">
                      <span className="truncate font-medium text-[#1F2922]">
                        {o.customer_name} • {o.customer_phone}
                      </span>
                      <span>{new Date(o.created_at).toLocaleDateString()}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <StatusBadge status={o.order_status} type="order" />
                      <StatusBadge status={o.payment_status} type="payment" />
                      <span className="rounded-full bg-[#F3F8F4] px-2 py-0.5 text-[11px] font-medium text-[#1F2922]">
                        {o.payment_method}
                      </span>
                      {o.telegram_connected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F0E7] px-2 py-0.5 text-[11px] font-medium text-[#213D29]">
                          <Send className="h-2.5 w-2.5" /> Telegram
                        </span>
                      )}
                    </div>
                  </Link>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7FAF8] text-xs uppercase text-[#647268]">
                    <tr>
                      <th className="px-5 py-3">Order</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Telegram</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8EFE9]">
                    {data.recent_orders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#F7FAF8]">
                        <td className="px-5 py-3 font-semibold text-[#1F2922]">
                          #{o.order_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#1F2922]">{o.customer_name}</p>
                          <p className="text-xs text-[#647268]">{o.customer_phone}</p>
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#1F2922]">
                          {formatPrice(o.total)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium text-[#1F2922]">
                              {o.payment_method}
                            </span>
                            <StatusBadge status={o.payment_status} type="payment" className="w-fit" />
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={o.order_status} type="order" />
                        </td>
                        <td className="px-4 py-3">
                          {o.telegram_connected ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#3F6E4D]">
                              <Send className="h-3 w-3" /> Linked
                            </span>
                          ) : (
                            <span className="text-xs text-[#647268]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Best Sellers */}
        <section className="admin-card p-4 sm:p-5 lg:col-span-4">
          <h2 className="mb-3 font-display text-base font-bold text-[#1F2922] sm:text-lg">
            Best-Selling Products
          </h2>
          {(data?.best_selling_products || []).length === 0 ? (
            <p className="text-xs text-[#647268]">
              Top products will appear once orders are completed.
            </p>
          ) : (
            <div className="space-y-3">
              {data.best_selling_products.map((prod, idx) => (
                <div key={prod.product_id || idx} className="flex items-center gap-3">
                  <img
                    src={resolveAssetUrl(prod.product_image_url)}
                    alt={prod.product_name}
                    className="h-11 w-11 shrink-0 rounded-xl border border-[#E8EFE9] bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#1F2922]">
                      {prod.product_name}
                    </p>
                    <p className="text-[11px] text-[#647268]">{prod.units_sold} sold</p>
                  </div>
                  <span className="text-xs font-bold text-[#3F6E4D]">
                    {formatPrice(prod.revenue)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
