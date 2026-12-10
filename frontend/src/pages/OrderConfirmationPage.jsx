import React, { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Copy,
  PackageSearch,
  Upload,
  QrCode,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import PageTransition from '../components/common/PageTransition';
import StatusBadge from '../components/common/StatusBadge';
import TelegramConnectCard from '../components/checkout/TelegramConnectCard';

export default function OrderConfirmationPage() {
  const { orderNumber } = useParams();
  const location = useLocation();
  const { settings } = useSettings();
  const { showToast } = useToast();

  const initialData = location.state?.orderData || null;
  const [order, setOrder] = useState(initialData?.order || null);
  const [items] = useState(initialData?.items || []);
  const [telegramConnected, setTelegramConnected] = useState(
    Boolean(initialData?.telegram_connected)
  );

  // Late KHQR proof upload on confirmation page
  const [txRef, setTxRef] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  if (!order) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-sage-600" />
          <h1 className="mt-4 font-display text-4xl font-semibold text-ink">
            Order #{orderNumber}
          </h1>
          <p className="mt-2 text-sm text-muted">
            To protect your privacy, full order details are only displayed directly after checkout
            or through your secure order tracking link.
          </p>
          <Link to={`/track?orderNumber=${orderNumber}`} className="btn-primary mt-6">
            Track Order #{orderNumber}
          </Link>
        </div>
      </PageTransition>
    );
  }

  const trackingPath = `/track?token=${encodeURIComponent(order.tracking_token)}`;
  const fullTrackingUrl = `${window.location.origin}${trackingPath}`;

  const copyTrackingLink = () => {
    navigator.clipboard?.writeText(fullTrackingUrl);
    showToast('Secure tracking link copied to clipboard');
  };

  const handleProofUpload = async (e) => {
    e.preventDefault();
    if (!proofFile || txRef.trim().length < 3) {
      showToast('Please attach your receipt image and enter the transaction reference.', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('tracking_token', order.tracking_token);
      fd.append('transaction_reference', txRef.trim());
      fd.append('proof', proofFile);
      const { data } = await api.post(`/orders/${order.id}/payment-proof`, fd);
      setOrder((prev) => ({ ...prev, payment_status: data.payment_status }));
      showToast('KHQR receipt uploaded! Our team will verify your transfer shortly.');
    } catch (err) {
      showToast(getApiError(err, 'Failed to upload payment proof.'), 'error');
    } finally {
      setUploading(false);
    }
  };

  const needsKhqrProof =
    order.payment_method === 'KHQR' &&
    ['pending', 'rejected'].includes(order.payment_status);

  return (
    <PageTransition>
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="rounded-3xl border border-sage-200 bg-sage-50/70 p-8 text-center"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#DCE8DC] text-[#333A34]">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-sage-700">
            Order Received
          </p>
          <h1 className="mt-1 font-display text-4xl font-semibold text-ink sm:text-5xl">
            Thank you, {order.customer_name}!
          </h1>
          <p className="mt-2 text-sm text-muted">
            Your unique order number is{' '}
            <strong className="font-semibold text-ink">#{order.order_number}</strong>. Save your
            private tracking link below to follow every step of your delivery.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link to={trackingPath} className="btn-primary">
              <PackageSearch className="h-4 w-4" />
              Track My Order
            </Link>
            <button type="button" onClick={copyTrackingLink} className="btn-secondary">
              <Copy className="h-4 w-4" />
              Copy Private Tracking Link
            </button>
          </div>
        </motion.div>

        {/* Connect Telegram right after order if not connected during checkout */}
        <div className="mt-6">
          <TelegramConnectCard
            orderId={order.id}
            trackingToken={order.tracking_token}
            initialConnected={telegramConnected}
            onConnectedChange={(val) => setTelegramConnected(val)}
          />
        </div>

        {/* KHQR Proof Upload Card if still pending */}
        {needsKhqrProof && (
          <section className="card-surface mt-6 p-6">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-sage-700" />
              <h2 className="font-display text-2xl font-semibold text-ink">
                Complete Your KHQR Payment
              </h2>
            </div>
            <p className="mt-1 text-xs text-muted">
              Scan the KHQR code below for exact total <strong>{formatPrice(order.total)}</strong>,
              then upload your payment receipt for manual verification.
            </p>

            <div className="mt-5 grid items-center gap-6 md:grid-cols-12">
              <div className="md:col-span-5">
                <img
                  src={resolveAssetUrl(settings.khqr_image_url)}
                  alt="June Skincare Shop KHQR"
                  className="mx-auto max-h-60 rounded-2xl border border-sage-200 bg-white p-2"
                />
              </div>
              <form onSubmit={handleProofUpload} className="space-y-4 md:col-span-7">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink">
                    Transaction Reference *
                  </label>
                  <input
                    required
                    type="text"
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="e.g. ABA-98123456"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink">
                    Payment Screenshot / Receipt *
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-sage-300 bg-alabaster px-4 py-3 text-xs text-muted hover:border-sage-500">
                    <Upload className="h-4 w-4 text-sage-600" />
                    <span className="truncate">
                      {proofFile ? proofFile.name : 'Select receipt image (JPG, PNG, PDF)'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </div>
                <button type="submit" disabled={uploading} className="btn-primary w-full">
                  {uploading ? 'Uploading Receipt...' : 'Submit Payment Proof'}
                </button>
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-sage-600" />
                  Admin will manually confirm receipt against our bank account and notify you via Telegram.
                </p>
              </form>
            </div>
          </section>
        )}

        {/* Order Details Summary */}
        <section className="card-surface mt-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sage-100 pb-4">
            <h2 className="font-display text-2xl font-semibold text-ink">Order Summary</h2>
            <div className="flex items-center gap-2">
              <StatusBadge status={order.order_status} type="order" />
              <StatusBadge status={order.payment_status} type="payment" />
            </div>
          </div>

          <div className="mt-4 divide-y divide-sage-100">
            {items.map((item, idx) => (
              <div key={item.product_id || idx} className="flex items-center gap-4 py-3.5">
                <img
                  src={resolveAssetUrl(item.product_image_url)}
                  alt={item.product_name}
                  className="h-14 w-14 rounded-xl object-cover bg-alabaster"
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
            {Number(order.discount) > 0 && (
              <div className="flex justify-between text-sage-700">
                <span>Discounts</span>
                <span>-{formatPrice(order.discount)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted">
              <span>Delivery Fee</span>
              <span>{Number(order.delivery_fee) === 0 ? 'FREE' : formatPrice(order.delivery_fee)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span>Payment Method</span>
              <span className="font-medium text-ink">{order.payment_method}</span>
            </div>
            <div className="flex justify-between border-t border-sage-100 pt-3 text-base font-semibold text-ink">
              <span>Total</span>
              <span>{formatPrice(order.total)}</span>
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <Link to="/shop" className="btn-ghost text-sage-700">
              Continue Shopping
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </div>
    </PageTransition>
  );
}
