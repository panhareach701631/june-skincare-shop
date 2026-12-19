import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  PackageSearch,
  Check,
  Clock,
  Package,
  Truck,
  Home,
  XCircle,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useLiveSync } from '../hooks/useLiveSync';
import LiveRefreshBar from '../components/common/LiveRefreshBar';
import PageTransition from '../components/common/PageTransition';
import StatusBadge from '../components/common/StatusBadge';
import TelegramConnectCard from '../components/checkout/TelegramConnectCard';

const TIMELINE_STEPS = [
  { key: 'pending', label: 'Order Placed', icon: Clock },
  { key: 'confirmed', label: 'Confirmed', icon: Check },
  { key: 'processing', label: 'Processing', icon: Package },
  { key: 'shipped', label: 'Shipped', icon: Truck },
  { key: 'delivered', label: 'Delivered', icon: Home },
];

const STEP_INDEX = {
  pending: 0,
  confirmed: 1,
  processing: 2,
  shipped: 3,
  delivered: 4,
};

export default function OrderTrackingPage() {
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();

  const initialToken = searchParams.get('token') || '';
  const initialOrderNum = searchParams.get('orderNumber') || '';

  const [orderNumber, setOrderNumber] = useState(initialOrderNum);
  const [phone, setPhone] = useState('');
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(initialToken));
  const [error, setError] = useState('');

  // Optional KHQR proof re-upload if payment was rejected/pending
  const [txRef, setTxRef] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const fetchOrder = useCallback(async (params, { silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/orders/track', { params });
      setOrder(data.order);
    } catch (err) {
      if (!silent) {
        setOrder(null);
        setError(getApiError(err, 'Order not found. Please double-check your details.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialToken) {
      fetchOrder({ token: initialToken });
    }
  }, [initialToken, fetchOrder]);

  const { isLive, lastUpdated, refreshing, triggerRefresh } = useLiveSync({
    scope: 'order',
    trackingToken: order?.tracking_token || '',
    enabled: Boolean(order?.tracking_token),
    onSync: async ({ silent }) => {
      if (order?.tracking_token) {
        await fetchOrder({ token: order.tracking_token }, { silent });
      }
    },
    onEvent: (evt, payload) => {
      if (evt === 'order_updated' && payload?.order_status) {
        showToast(`Order status updated to ${payload.order_status}!`);
      } else if (evt === 'payment_updated' && payload?.payment_status) {
        showToast(`Payment status updated to ${payload.payment_status}!`);
      }
    },
  });

  const handleLookupSubmit = (e) => {
    e.preventDefault();
    if (!orderNumber.trim() || !phone.trim()) {
      setError('Please enter both your order number and phone number.');
      return;
    }
    fetchOrder({ orderNumber: orderNumber.trim(), phone: phone.trim() });
  };

  const handleUploadProof = async (e) => {
    e.preventDefault();
    if (!order || !proofFile || txRef.trim().length < 3) {
      showToast('Please attach a receipt image and enter a valid transaction reference.', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('tracking_token', order.tracking_token);
      fd.append('transaction_reference', txRef.trim());
      fd.append('proof', proofFile);
      await api.post(`/orders/${order.id}/payment-proof`, fd);
      showToast('Payment receipt submitted for verification.');
      await fetchOrder({ token: order.tracking_token });
      setTxRef('');
      setProofFile(null);
    } catch (err) {
      showToast(getApiError(err, 'Could not upload receipt.'), 'error');
    } finally {
      setUploading(false);
    }
  };

  const isTerminated = order && ['cancelled', 'rejected'].includes(order.order_status);
  const activeStep = order ? STEP_INDEX[order.order_status] ?? 0 : 0;

  return (
    <PageTransition>
      <div className="border-b border-sage-100 bg-alabaster">
        <div className="mx-auto max-w-4xl px-4 py-12 text-center sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-sage-600">
            Live Order Status
          </p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-ink sm:text-5xl">
            Track Your Order
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted">
            Enter your order number and phone number below, or open the private tracking link sent
            to you on Telegram.
          </p>

          <form
            onSubmit={handleLookupSubmit}
            className="mx-auto mt-7 grid max-w-2xl gap-3 rounded-2xl border border-sage-100 bg-white p-4 shadow-card sm:grid-cols-12"
          >
            <input
              type="text"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              placeholder="Order # (e.g. JUNE0001)"
              className="input-field sm:col-span-5"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number used at checkout"
              className="input-field sm:col-span-4"
            />
            <button type="submit" disabled={loading} className="btn-primary sm:col-span-3">
              <PackageSearch className="h-4 w-4" />
              {loading ? 'Searching...' : 'Track'}
            </button>
          </form>

          {error && (
            <p className="mt-4 text-sm font-medium text-red-600">{error}</p>
          )}
        </div>
      </div>

      {order && (
        <div className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
          {/* Header & Progress Timeline */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="card-surface p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-sage-100 pb-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-sage-600">
                  Order #{order.order_number}
                </p>
                <h2 className="mt-1 font-display text-3xl font-semibold text-ink">
                  Hi {order.customer_first_name}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Placed on {new Date(order.created_at).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={order.order_status} type="order" />
                  <StatusBadge status={order.payment_status} type="payment" />
                  {order.telegram_connected && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sage-100 px-2.5 py-0.5 text-xs font-medium text-sage-800">
                      <Send className="h-3 w-3" />
                      Telegram Linked
                    </span>
                  )}
                </div>
                <LiveRefreshBar
                  variant="store"
                  isLive={isLive}
                  refreshing={refreshing}
                  lastUpdated={lastUpdated}
                  onRefresh={triggerRefresh}
                />
              </div>
            </div>

            {isTerminated ? (
              <div className="mt-6 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                <XCircle className="h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold capitalize">Order {order.order_status}</p>
                  <p className="text-xs text-red-700">
                    Please reach out to June Skincare Shop if you need assistance or wish to place a new order.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-8">
                <div className="relative grid grid-cols-5 gap-2">
                  {/* Connecting Bar */}
                  <div className="absolute left-[10%] right-[10%] top-5 h-1 rounded-full bg-[#F3E9E5]" />
                  <div
                    className="absolute left-[10%] top-5 h-1 rounded-full bg-[#DCE8DC] transition-all duration-300"
                    style={{ width: `${(activeStep / 4) * 80}%` }}
                  />

                  {TIMELINE_STEPS.map((step, idx) => {
                    const Icon = step.icon;
                    const completed = idx <= activeStep;
                    const isCurrent = idx === activeStep;
                    return (
                      <div key={step.key} className="relative z-10 flex flex-col items-center text-center">
                        <div
                          className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors ${
                            completed
                              ? 'border-[#C6DBC6] bg-[#DCE8DC] text-[#333A34]'
                              : 'border-[#ECE4DF] bg-white text-[#77716F]'
                          } ${isCurrent ? 'ring-4 ring-[#F3E9E5]' : ''}`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <p
                          className={`mt-2.5 text-[11px] font-semibold sm:text-xs ${
                            completed ? 'text-ink' : 'text-muted'
                          }`}
                        >
                          {step.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Shipment & Protected Delivery Info */}
            <div className="mt-8 grid gap-4 rounded-2xl bg-alabaster p-4 text-xs sm:grid-cols-3">
              <div>
                <p className="font-semibold uppercase tracking-wider text-muted">Delivery Area</p>
                <p className="mt-1 font-medium text-ink">{order.delivery_area}</p>
                <p className="mt-0.5 text-muted">Phone: {order.customer_phone_masked}</p>
              </div>
              <div>
                <p className="font-semibold uppercase tracking-wider text-muted">Payment</p>
                <p className="mt-1 font-medium text-ink">
                  {order.payment_method} ({order.payment_status})
                </p>
                {order.payment?.transaction_reference && (
                  <p className="mt-0.5 text-muted">Ref: {order.payment.transaction_reference}</p>
                )}
              </div>
              <div>
                <p className="font-semibold uppercase tracking-wider text-muted">Shipment</p>
                <p className="mt-1 font-medium text-ink">
                  {order.shipment?.carrier || 'June Express Courier'}
                </p>
                {order.shipment?.tracking_reference && (
                  <p className="mt-0.5 text-sage-700">
                    Tracking: {order.shipment.tracking_reference}
                  </p>
                )}
                {order.shipment?.delivery_notes && (
                  <p className="mt-0.5 text-muted">{order.shipment.delivery_notes}</p>
                )}
              </div>
            </div>

            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-sage-600" />
              Personal street address and phone digits are masked for your privacy.
            </p>
          </motion.section>

          {/* Connect Telegram if not connected yet */}
          {!order.telegram_connected && !isTerminated && (
            <TelegramConnectCard
              orderId={order.id}
              trackingToken={order.tracking_token}
              initialConnected={false}
              onConnectedChange={() => fetchOrder({ token: order.tracking_token })}
            />
          )}

          {/* Re-upload KHQR Proof if pending or rejected */}
          {order.payment_method === 'KHQR' &&
            ['pending', 'rejected'].includes(order.payment_status) &&
            !isTerminated && (
              <section className="card-surface p-6">
                <h3 className="font-display text-2xl font-semibold text-ink">
                  {order.payment_status === 'rejected'
                    ? 'Resubmit KHQR Payment Receipt'
                    : 'Upload KHQR Payment Receipt'}
                </h3>
                {order.payment?.rejection_reason && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    Admin note: {order.payment.rejection_reason}
                  </p>
                )}
                <form onSubmit={handleUploadProof} className="mt-4 grid gap-3 sm:grid-cols-12">
                  <input
                    required
                    type="text"
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="Transaction Reference"
                    className="input-field sm:col-span-4"
                  />
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-sage-300 bg-alabaster px-3 py-2.5 text-xs text-muted sm:col-span-5">
                    <Upload className="h-4 w-4 text-sage-600" />
                    <span className="truncate">{proofFile ? proofFile.name : 'Choose receipt...'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  <button type="submit" disabled={uploading} className="btn-primary sm:col-span-3">
                    {uploading ? 'Uploading...' : 'Submit Proof'}
                  </button>
                </form>
              </section>
            )}

          {/* Ordered Products */}
          <section className="card-surface p-6">
            <h3 className="font-display text-2xl font-semibold text-ink">Ordered Products</h3>
            <div className="mt-4 divide-y divide-sage-100">
              {order.items.map((item) => (
                <div key={item.id} className="flex items-center gap-4 py-3.5">
                  <img
                    src={resolveAssetUrl(item.product_image_url)}
                    alt={item.product_name}
                    className="h-16 w-16 rounded-xl object-cover bg-alabaster"
                  />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-ink">{item.product_name}</p>
                    <p className="text-xs text-muted">
                      Qty {item.quantity} × {formatPrice(item.unit_price)}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-ink">{formatPrice(item.line_total)}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-2 border-t border-sage-100 pt-4 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>{formatPrice(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-sage-700">
                  <span>Discount</span>
                  <span>-{formatPrice(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-muted">
                <span>Delivery Fee</span>
                <span>{order.delivery_fee === 0 ? 'FREE' : formatPrice(order.delivery_fee)}</span>
              </div>
              <div className="flex justify-between border-t border-sage-100 pt-3 text-base font-semibold text-ink">
                <span>Total</span>
                <span>{formatPrice(order.total)}</span>
              </div>
            </div>
          </section>
        </div>
      )}
    </PageTransition>
  );
}
