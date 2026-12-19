import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Send,
  Eye,
  RefreshCw,
  Truck,
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Phone,
  X,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useLiveSync } from '../../hooks/useLiveSync';
import LiveRefreshBar from '../../components/common/LiveRefreshBar';
import StatusBadge from '../../components/common/StatusBadge';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [filters, setFilters] = useState({
    search: '',
    orderStatus: searchParams.get('status') || '',
    paymentMethod: '',
    dateFrom: '',
    dateTo: '',
  });

  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [shipmentForm, setShipmentForm] = useState({
    carrier: '',
    tracking_reference: '',
    delivery_notes: '',
  });
  const [updatingId, setUpdatingId] = useState(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState(null);

  const loadOrders = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError('');
      const params = {};
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      try {
        const { data } = await api.get('/admin/orders', { params });
        setOrders(data.orders || []);
      } catch (err) {
        if (!silent) setError(getApiError(err, 'Failed to load orders.'));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    const t = setTimeout(() => loadOrders(), 180);
    return () => clearTimeout(t);
  }, [loadOrders]);

  const { isLive, lastUpdated, refreshing, triggerRefresh } = useLiveSync({
    scope: 'admin',
    onSync: async ({ silent }) => {
      await loadOrders({ silent });
      if (selectedOrderId) {
        api
          .get(`/admin/orders/${selectedOrderId}`)
          .then(({ data }) => setDetail(data))
          .catch(() => {});
      }
    },
    onEvent: (evt, payload) => {
      if (evt === 'order_created' && payload?.order_number) {
        showToast(`New order #${payload.order_number} received!`);
      } else if (evt === 'order_updated' && payload?.order_number) {
        showToast(`Order #${payload.order_number} updated to ${payload.order_status}.`, 'info');
      } else if (evt === 'payment_submitted' && payload?.order_number) {
        showToast(`KHQR receipt uploaded for #${payload.order_number}.`, 'info');
      }
    },
  });

  const openOrderDetail = async (id) => {
    setSelectedOrderId(id);
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/admin/orders/${id}`);
      setDetail(data);
      setShipmentForm({
        carrier: data.shipment?.carrier || '',
        tracking_reference: data.shipment?.tracking_reference || '',
        delivery_notes: data.shipment?.delivery_notes || '',
      });
    } catch (err) {
      showToast(getApiError(err, 'Failed to load order details.'), 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStatusChange = async (orderId, nextStatus) => {
    setUpdatingId(orderId);
    try {
      await api.patch(`/admin/orders/${orderId}/status`, {
        status: nextStatus,
        ...(selectedOrderId === orderId
          ? {
              carrier: shipmentForm.carrier || undefined,
              trackingReference: shipmentForm.tracking_reference || undefined,
              tracking_reference: shipmentForm.tracking_reference || undefined,
              delivery_notes: shipmentForm.delivery_notes || undefined,
            }
          : {}),
      });
      showToast(`Order marked as ${nextStatus}.`);
      loadOrders();
      if (selectedOrderId === orderId) {
        await openOrderDetail(orderId);
      }
    } catch (err) {
      showToast(getApiError(err, 'Could not update order status.'), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handlePaymentReview = async (orderId, status) => {
    let rejectionReason;
    if (status === 'rejected') {
      const input = window.prompt('Enter payment rejection reason for customer:', 'Receipt amount or reference could not be verified.');
      if (input === null) return;
      rejectionReason = input.trim();
    }
    setUpdatingId(orderId);
    try {
      await api.patch(`/admin/payments/${orderId}/review`, {
        status,
        rejection_reason: rejectionReason || undefined,
      });
      showToast(`Payment marked as ${status}.`);
      loadOrders();
      if (selectedOrderId === orderId) {
        await openOrderDetail(orderId);
      }
    } catch (err) {
      showToast(getApiError(err, 'Could not update payment status.'), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const openProofImage = async (payment) => {
    if (!payment) return;
    if (payment.proof_access_url && /^https?:\/\//i.test(payment.proof_access_url)) {
      setProofPreviewUrl(payment.proof_access_url);
      return;
    }
    try {
      const res = await api.get(`/admin/payments/${payment.id}/proof`, { responseType: 'blob' });
      setProofPreviewUrl(URL.createObjectURL(res.data));
    } catch (err) {
      showToast(getApiError(err, 'Could not load payment receipt image.'), 'error');
    }
  };

  const handleSaveShipment = async (e) => {
    e.preventDefault();
    if (!selectedOrderId) return;
    setUpdatingId(selectedOrderId);
    try {
      await api.patch(`/admin/orders/${selectedOrderId}/shipment`, shipmentForm);
      showToast('Delivery tracking & notes saved.');
      await openOrderDetail(selectedOrderId);
    } catch (err) {
      showToast(getApiError(err, 'Failed to save shipment details.'), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRetryTelegram = async (orderId) => {
    try {
      const { data } = await api.post(`/admin/orders/${orderId}/telegram/retry`);
      showToast(`Telegram retry finished: ${data.succeeded} sent, ${data.failed} failed.`, 'info');
      await openOrderDetail(orderId);
    } catch (err) {
      showToast(getApiError(err, 'Failed to retry Telegram messages.'), 'error');
    }
  };

  const clearAllFilters = () => {
    setFilters({ search: '', orderStatus: '', paymentMethod: '', dateFrom: '', dateTo: '' });
    setSearchParams({});
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">Orders</h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Confirm orders, verify payments, and update delivery status in real time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LiveRefreshBar
            isLive={isLive}
            refreshing={refreshing}
            lastUpdated={lastUpdated}
            onRefresh={triggerRefresh}
          />
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="admin-btn-secondary min-h-[34px] px-3 py-1.5 text-xs md:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
          </button>
        </div>
      </div>

      {/* Search + Status Pills + Collapsible Advanced Filters */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647268]" />
          <input
            type="search"
            placeholder="Search order #, customer name, or phone..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            className="admin-input pl-10 pr-9"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => setFilters({ ...filters, search: '' })}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#647268]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Horizontal Scrollable Status Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => {
            const active = filters.orderStatus === tab.value;
            return (
              <button
                key={tab.value || 'all'}
                type="button"
                onClick={() => setFilters({ ...filters, orderStatus: tab.value })}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#3F6E4D] text-white'
                    : 'border border-[#DCE6DE] bg-white text-[#647268] hover:bg-[#F3F8F4] hover:text-[#1F2922]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Date & Payment Method Filters */}
        <div
          className={`${
            showFilters ? 'grid' : 'hidden md:grid'
          } admin-card grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-3 md:grid-cols-4`}
        >
          <select
            value={filters.paymentMethod}
            onChange={(e) => setFilters({ ...filters, paymentMethod: e.target.value })}
            className="admin-input"
          >
            <option value="">All Payment Methods</option>
            <option value="COD">Cash on Delivery (COD)</option>
            <option value="KHQR">KHQR Transfer</option>
          </select>
          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
            className="admin-input"
            aria-label="Date from"
          />
          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })}
            className="admin-input"
            aria-label="Date to"
          />
          <button
            type="button"
            onClick={clearAllFilters}
            className="admin-btn-secondary text-xs"
          >
            Reset Filters
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Orders List: Mobile Cards (md:hidden) + Desktop Table (hidden md:block) */}
      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={5} />
        </div>
      ) : orders.length === 0 ? (
        <div className="admin-card p-10 text-center">
          <p className="text-sm text-[#647268]">No orders match your current filters.</p>
          <button type="button" onClick={clearAllFilters} className="admin-btn-soft mt-4 text-xs">
            Show All Orders
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Friendly Cards — Zero Horizontal Scroll */}
          <div className="space-y-3 md:hidden">
            {orders.map((o) => {
              const busy = updatingId === o.id;
              const nextPrimary = (o.allowed_next_statuses || []).find(
                (s) => !['cancelled', 'rejected'].includes(s)
              );
              return (
                <div key={o.id} className="admin-card space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-base font-bold text-[#1F2922]">
                          #{o.order_number}
                        </span>
                        {o.telegram_connected && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F0E7] px-2 py-0.5 text-[10px] font-semibold text-[#213D29]">
                            <Send className="h-2.5 w-2.5" /> Telegram
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#647268]">
                        {new Date(o.created_at).toLocaleString()} • {o.item_count} item
                        {o.item_count === 1 ? '' : 's'}
                      </p>
                    </div>
                    <p className="font-display text-base font-bold text-[#1F2922]">
                      {formatPrice(o.total)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-[#F7FAF8] px-3 py-2 text-xs">
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold text-[#1F2922]">{o.customer_name}</p>
                      <p className="text-[#647268]">{o.zone_province || 'Delivery'}</p>
                    </div>
                    <a
                      href={`tel:${o.customer_phone}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DCE6DE] bg-white px-2.5 py-1.5 font-semibold text-[#1F2922]"
                    >
                      <Phone className="h-3 w-3 text-[#3F6E4D]" />
                      {o.customer_phone}
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={o.order_status} type="order" />
                    <StatusBadge status={o.payment_status} type="payment" />
                    <span className="rounded-full border border-[#E4ECE6] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#1F2922]">
                      {o.payment_method}
                    </span>
                  </div>

                  {/* Direct 1-Tap Action Buttons on Mobile */}
                  <div className="flex flex-wrap gap-2 border-t border-[#E8EFE9] pt-3">
                    {o.order_status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusChange(o.id, 'confirmed')}
                          className="admin-btn-primary min-h-[40px] flex-1 px-3 py-2 text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Confirm
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusChange(o.id, 'rejected')}
                          className="tap-scale inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </button>
                      </>
                    ) : nextPrimary ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatusChange(o.id, nextPrimary)}
                        className="admin-btn-primary min-h-[40px] flex-1 px-3 py-2 text-xs capitalize"
                      >
                        Mark {nextPrimary}
                      </button>
                    ) : null}

                    {o.payment_method === 'KHQR' && o.payment_status === 'submitted' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePaymentReview(o.id, 'verified')}
                        className="admin-btn-soft min-h-[40px] px-3 py-2 text-xs"
                      >
                        Verify KHQR
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openOrderDetail(o.id)}
                      className="admin-btn-secondary min-h-[40px] px-3.5 py-2 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Data Table */}
          <div className="admin-card hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7FAF8] text-xs uppercase text-[#647268]">
                  <tr>
                    <th className="px-5 py-3.5">Order</th>
                    <th className="px-4 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">Total</th>
                    <th className="px-4 py-3.5">Payment</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Telegram</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EFE9]">
                  {orders.map((o) => {
                    const busy = updatingId === o.id;
                    const nextPrimary = (o.allowed_next_statuses || []).find(
                      (s) => !['cancelled', 'rejected'].includes(s)
                    );
                    return (
                      <tr key={o.id} className="hover:bg-[#F9FCFA]">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-[#1F2922]">#{o.order_number}</p>
                          <p className="text-[11px] text-[#647268]">
                            {new Date(o.created_at).toLocaleDateString()} • {o.item_count} items
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-[#1F2922]">{o.customer_name}</p>
                          <p className="text-xs text-[#647268]">{o.customer_phone}</p>
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-[#1F2922]">
                          {formatPrice(o.total)}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-xs font-medium text-[#1F2922]">{o.payment_method}</p>
                          <StatusBadge status={o.payment_status} type="payment" className="mt-1" />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={o.order_status} type="order" />
                        </td>
                        <td className="px-4 py-3.5">
                          {o.telegram_connected ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F0E7] px-2.5 py-0.5 text-xs font-medium text-[#213D29]">
                              <Send className="h-3 w-3" /> Linked
                            </span>
                          ) : (
                            <span className="text-xs text-[#647268]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            {nextPrimary && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleStatusChange(o.id, nextPrimary)}
                                className="admin-btn-soft min-h-[36px] px-3 py-1.5 text-xs capitalize"
                              >
                                {nextPrimary === 'confirmed' ? 'Confirm' : nextPrimary}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openOrderDetail(o.id)}
                              className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" /> Manage
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Order Detail & Full Management Modal */}
      <Modal
        isOpen={Boolean(selectedOrderId)}
        onClose={() => {
          setSelectedOrderId(null);
          setDetail(null);
        }}
        title={detail?.order ? `Order #${detail.order.order_number}` : 'Order Details'}
        maxWidth="max-w-3xl"
      >
        {detailLoading || !detail ? (
          <TableSkeleton rows={4} />
        ) : (
          <div className="space-y-5">
            {/* Order Status Actions */}
            <div className="space-y-3 rounded-2xl border border-[#DCE6DE] bg-[#F5FAF6] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={detail.order.order_status} type="order" />
                  <StatusBadge status={detail.order.payment_status} type="payment" />
                  {detail.telegram_connection?.connection_status === 'connected' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-[#213D29]">
                      <Send className="h-3 w-3" /> Telegram Linked
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#647268]">
                  {new Date(detail.order.created_at).toLocaleString()}
                </span>
              </div>

              {(detail.order.allowed_next_statuses || []).length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {detail.order.allowed_next_statuses.map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingId === detail.order.id}
                      onClick={() => handleStatusChange(detail.order.id, st)}
                      className={`tap-scale min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold capitalize ${
                        ['rejected', 'cancelled'].includes(st)
                          ? 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
                          : 'bg-[#3F6E4D] text-white hover:bg-[#335B3F]'
                      }`}
                    >
                      Mark {st}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Inline Payment Verification Block */}
            <div className="rounded-2xl border border-[#E4ECE6] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#647268]">
                    Payment ({detail.order.payment_method})
                  </p>
                  <p className="mt-1 text-sm font-bold text-[#1F2922]">
                    {formatPrice(detail.order.total)} • Status: {detail.order.payment_status}
                  </p>
                  {detail.payment?.transaction_reference && (
                    <p className="mt-0.5 font-mono text-xs text-[#3F6E4D]">
                      Ref: {detail.payment.transaction_reference}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {detail.payment?.proof_storage_path && (
                    <button
                      type="button"
                      onClick={() => openProofImage(detail.payment)}
                      className="admin-btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" /> View Receipt
                    </button>
                  )}

                  {detail.order.payment_method === 'KHQR' &&
                    ['pending', 'submitted'].includes(detail.order.payment_status) && (
                      <>
                        <button
                          type="button"
                          disabled={updatingId === detail.order.id}
                          onClick={() => handlePaymentReview(detail.order.id, 'verified')}
                          className="admin-btn-primary min-h-[38px] px-3 py-1.5 text-xs"
                        >
                          Verify Payment
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === detail.order.id}
                          onClick={() => handlePaymentReview(detail.order.id, 'rejected')}
                          className="tap-scale min-h-[38px] rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
                        >
                          Reject
                        </button>
                      </>
                    )}

                  {detail.order.payment_method === 'COD' &&
                    detail.order.payment_status === 'pending' && (
                      <button
                        type="button"
                        disabled={updatingId === detail.order.id}
                        onClick={() => handlePaymentReview(detail.order.id, 'paid')}
                        className="admin-btn-soft min-h-[38px] px-3 py-1.5 text-xs"
                      >
                        Mark COD Paid
                      </button>
                    )}
                </div>
              </div>
            </div>

            {/* Customer & Delivery Address */}
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-2xl border border-[#E4ECE6] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#647268]">
                  Customer
                </p>
                <p className="mt-1 font-semibold text-[#1F2922]">{detail.order.customer_name}</p>
                <a
                  href={`tel:${detail.order.customer_phone}`}
                  className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#3F6E4D] hover:underline"
                >
                  <Phone className="h-3 w-3" /> {detail.order.customer_phone}
                </a>
                {detail.order.delivery_instructions && (
                  <p className="mt-2 rounded-lg bg-[#F7FAF8] p-2 text-xs text-[#1F2922]">
                    Note: {detail.order.delivery_instructions}
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-[#E4ECE6] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#647268]">
                  Delivery Address
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#1F2922]">
                  {[
                    detail.order.delivery_address?.street,
                    detail.order.delivery_address?.village,
                    detail.order.delivery_address?.commune,
                    detail.order.delivery_address?.district,
                    detail.order.delivery_address?.province,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                <p className="mt-1.5 text-xs text-[#647268]">
                  Zone: {detail.order.zone_name || 'Standard'} • Delivery:{' '}
                  {formatPrice(detail.order.delivery_fee)}
                </p>
              </div>
            </div>

            {/* Ordered Products */}
            <div className="rounded-2xl border border-[#E4ECE6] p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#647268]">
                Ordered Products
              </p>
              <div className="divide-y divide-[#E8EFE9]">
                {detail.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <img
                      src={resolveAssetUrl(item.product_image_url)}
                      alt={item.product_name}
                      className="h-12 w-12 shrink-0 rounded-xl border border-[#E8EFE9] bg-white object-contain p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-[#1F2922]">{item.product_name}</p>
                      <p className="text-xs text-[#647268]">
                        Qty {item.quantity} × {formatPrice(item.unit_price)}
                      </p>
                    </div>
                    <p className="font-semibold text-[#1F2922]">{formatPrice(item.line_total)}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-1 border-t border-[#E8EFE9] pt-3 text-xs text-[#647268]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatPrice(detail.order.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span>{formatPrice(detail.order.delivery_fee)}</span>
                </div>
                <div className="flex justify-between pt-1 text-sm font-bold text-[#1F2922]">
                  <span>Total</span>
                  <span>{formatPrice(detail.order.total)}</span>
                </div>
              </div>
            </div>

            {/* Delivery Tracking Form */}
            <form onSubmit={handleSaveShipment} className="rounded-2xl border border-[#E4ECE6] p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#647268]">
                <Truck className="h-3.5 w-3.5 text-[#3F6E4D]" />
                Delivery Courier & Tracking
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Courier (e.g. J&T, Virak Buntham)"
                  value={shipmentForm.carrier}
                  onChange={(e) => setShipmentForm({ ...shipmentForm, carrier: e.target.value })}
                  className="admin-input"
                />
                <input
                  type="text"
                  placeholder="Tracking Number"
                  value={shipmentForm.tracking_reference}
                  onChange={(e) =>
                    setShipmentForm({ ...shipmentForm, tracking_reference: e.target.value })
                  }
                  className="admin-input"
                />
                <input
                  type="text"
                  placeholder="Delivery notes for customer..."
                  value={shipmentForm.delivery_notes}
                  onChange={(e) =>
                    setShipmentForm({ ...shipmentForm, delivery_notes: e.target.value })
                  }
                  className="admin-input sm:col-span-2"
                />
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={updatingId === detail.order.id}
                  className="admin-btn-soft text-xs"
                >
                  Save Delivery Details
                </button>
              </div>
            </form>

            {/* Telegram Log */}
            <div className="rounded-2xl border border-[#E4ECE6] p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#647268]">
                  Telegram Notifications
                </p>
                <button
                  type="button"
                  onClick={() => handleRetryTelegram(detail.order.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#3F6E4D] hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry Failed
                </button>
              </div>
              {detail.telegram_logs.length === 0 ? (
                <p className="text-xs text-[#647268]">No Telegram messages recorded yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {detail.telegram_logs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between rounded-xl bg-[#F7FAF8] px-3 py-2"
                    >
                      <span className="truncate font-medium text-[#1F2922]">{log.message_type}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          log.sent_status === 'failed'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-[#DCE8DC] text-[#213D29]'
                        }`}
                      >
                        {log.sent_status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Receipt Image Preview Modal */}
      <Modal
        isOpen={Boolean(proofPreviewUrl)}
        onClose={() => setProofPreviewUrl(null)}
        title="Payment Receipt"
        maxWidth="max-w-lg"
      >
        {proofPreviewUrl && (
          <img
            src={proofPreviewUrl}
            alt="Payment proof"
            className="mx-auto max-h-[65vh] rounded-2xl border border-[#E4ECE6] object-contain"
          />
        )}
      </Modal>
    </div>
  );
}
