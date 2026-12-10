import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Truck,
  Banknote,
  QrCode,
  Upload,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Lock,
  ChevronDown,
  ShoppingBag,
  ArrowLeft,
  X,
  Send,
  UserCheck,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../api/client';
import { useCart } from '../context/CartContext';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import PageTransition from '../components/common/PageTransition';
import TelegramConnectCard from '../components/checkout/TelegramConnectCard';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { items, summary, clearCart } = useCart();
  const { settings } = useSettings();
  const { showToast } = useToast();
  const { customer, isTelegramMiniApp } = useCustomerAuth();

  const [zones, setZones] = useState([]);
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [deliveryCalc, setDeliveryCalc] = useState({
    delivery_fee: 0,
    is_free_delivery: false,
    estimated_days: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  const [form, setForm] = useState({
    customer_name: '',
    customer_phone: '',
    province: '',
    district: '',
    commune: '',
    village: '',
    street: '',
    delivery_instructions: '',
    payment_method: 'COD',
    transaction_reference: '',
  });
  const [proofFile, setProofFile] = useState(null);
  const [checkoutSessionId, setCheckoutSessionId] = useState('');
  const [telegramConnected, setTelegramConnected] = useState(false);

  const hasAutoTelegramLink = Boolean(customer?.telegram_user_id);

  // Pre-fill checkout fields from signed-in customer or Telegram Mini App profile
  useEffect(() => {
    if (!customer) return;
    const savedAddr = customer.default_address || {};
    const validPhone =
      customer.phone && !String(customer.phone).startsWith('tg_') ? customer.phone : '';

    setForm((prev) => ({
      ...prev,
      customer_name: prev.customer_name || customer.full_name || '',
      customer_phone: prev.customer_phone || validPhone,
      province: savedAddr.province || customer.default_province || prev.province,
      district: prev.district || savedAddr.district || '',
      commune: prev.commune || savedAddr.commune || '',
      village: prev.village || savedAddr.village || '',
      street: prev.street || savedAddr.street || '',
    }));

    if (customer.telegram_user_id) {
      setTelegramConnected(true);
    }
  }, [customer]);

  useEffect(() => {
    api.get('/delivery-zones').then(({ data }) => {
      const list = data.zones || [];
      setZones(list);
      if (list.length > 0) {
        const preferredProvince = (customer?.default_address?.province || customer?.default_province || '').toLowerCase();
        const matched = preferredProvince
          ? list.find((z) => z.province.toLowerCase() === preferredProvince)
          : null;
        const chosen = matched || list[0];
        setSelectedZoneId(chosen.id);
        setForm((prev) => ({ ...prev, province: prev.province || chosen.province }));
      }
    });
  }, [customer]);

  useEffect(() => {
    if (!selectedZoneId) return;
    api
      .post('/delivery-zones/calculate', {
        delivery_zone_id: selectedZoneId,
        subtotal: summary.subtotal,
      })
      .then(({ data }) => setDeliveryCalc(data))
      .catch(() => {});
  }, [selectedZoneId, summary.subtotal]);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) || null,
    [zones, selectedZoneId]
  );

  const finalTotal = Number((summary.subtotal + Number(deliveryCalc.delivery_fee || 0)).toFixed(2));

  const handleZoneChange = (zoneId) => {
    setSelectedZoneId(zoneId);
    const z = zones.find((item) => item.id === zoneId);
    if (z) {
      setForm((prev) => ({ ...prev, province: z.province }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (items.length === 0) {
      setErrorMsg('Your shopping cart is empty.');
      return;
    }

    if (
      form.payment_method === 'KHQR' &&
      proofFile &&
      form.transaction_reference.trim().length < 3
    ) {
      setErrorMsg('Please enter your KHQR transaction reference alongside your payment receipt.');
      return;
    }

    setSubmitting(true);
    try {
      const orderPayload = {
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim(),
        delivery_zone_id: selectedZoneId,
        delivery_address: {
          province: form.province.trim(),
          district: form.district.trim(),
          commune: form.commune.trim(),
          village: form.village.trim(),
          street: form.street.trim(),
        },
        delivery_instructions: form.delivery_instructions.trim() || null,
        payment_method: form.payment_method,
        expected_delivery_fee: deliveryCalc.delivery_fee,
        checkout_session_id: checkoutSessionId || null,
        transaction_reference: form.transaction_reference.trim() || null,
        items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
      };

      const { data } = await api.post('/orders', orderPayload);

      let finalPaymentStatus = data.order.payment_status;
      if (
        form.payment_method === 'KHQR' &&
        proofFile &&
        form.transaction_reference.trim().length >= 3
      ) {
        const fd = new FormData();
        fd.append('tracking_token', data.order.tracking_token);
        fd.append('transaction_reference', form.transaction_reference.trim());
        fd.append('proof', proofFile);
        const proofRes = await api.post(`/orders/${data.order.id}/payment-proof`, fd);
        finalPaymentStatus = proofRes.data.payment_status;
      }

      clearCart();
      showToast(`Order #${data.order.order_number} placed successfully!`);
      navigate(`/order-confirmation/${data.order.order_number}`, {
        state: {
          orderData: {
            ...data,
            order: { ...data.order, payment_status: finalPaymentStatus },
          },
        },
      });
    } catch (err) {
      const msg = getApiError(err, 'Could not place your order. Please review your details.');
      setErrorMsg(msg);
      showToast(msg, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3E9E5] text-[#333A34]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#333A34]">Your cart is empty</h1>
          <p className="mt-2 text-sm text-[#77716F]">
            Add skincare products to your cart before checking out.
          </p>
          <Link to="/shop" className="btn-primary mt-6">
            Browse Products
          </Link>
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl overflow-x-hidden px-3.5 py-4 sm:px-6 sm:py-8">
        {/* Compact Top Header */}
        <div className="mb-4 sm:mb-6">
          <Link
            to="/cart"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#77716F] hover:text-[#333A34]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Cart
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-bold text-[#333A34] sm:text-3xl">
                {customer ? 'Express Checkout' : 'Guest Checkout'}
              </h1>
              <p className="text-xs text-[#77716F] sm:text-sm">
                {customer
                  ? `Signed in as ${customer.full_name} — order will be saved to your account.`
                  : 'No account needed — fast delivery nationwide.'}
              </p>
            </div>
            {customer ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCE8DC] px-3 py-1 text-[11px] font-semibold text-[#284730] sm:text-xs">
                <UserCheck className="h-3.5 w-3.5" />
                {isTelegramMiniApp ? 'Telegram Mini App' : 'Signed In'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCE8DC] px-3 py-1 text-[11px] font-semibold text-[#333A34] sm:text-xs">
                <Lock className="h-3 w-3" />
                Secure Order
              </span>
            )}
          </div>
        </div>

        {/* Collapsible Order Summary Bar at Top on Mobile */}
        <div className="mb-4 overflow-hidden rounded-2xl border border-[#ECE4DF] bg-white shadow-card lg:hidden">
          <button
            type="button"
            onClick={() => setMobileSummaryOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#333A34] sm:text-sm">
              <ShoppingBag className="h-4 w-4 shrink-0 text-[#D17E8A]" />
              <span className="truncate">
                {mobileSummaryOpen ? 'Hide' : 'Show'} Order Summary ({summary.itemCount})
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[#77716F] transition-transform duration-200 ${
                  mobileSummaryOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
            <span className="shrink-0 font-display text-base font-bold text-[#CE7B88]">
              {formatPrice(finalTotal)}
            </span>
          </button>

          <AnimatePresence>
            {mobileSummaryOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden border-t border-[#F3E9E5] bg-[#FAF8F5] px-4 py-3.5"
              >
                <div className="space-y-2.5">
                  {items.map((item) => (
                    <div key={item.product_id} className="flex items-center gap-2.5 text-xs">
                      <img
                        src={resolveAssetUrl(item.image_url)}
                        alt={item.name}
                        className="h-11 w-11 shrink-0 rounded-xl border border-[#ECE4DF] bg-white object-contain p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#333A34]">{item.name}</p>
                        <p className="text-[#77716F]">
                          Qty {item.quantity} × {formatPrice(item.effective_price)}
                        </p>
                      </div>
                      <span className="shrink-0 font-bold text-[#333A34]">
                        {formatPrice(item.effective_price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 space-y-1.5 border-t border-[#ECE4DF] pt-3 text-xs">
                  <div className="flex justify-between text-[#77716F]">
                    <span>Subtotal</span>
                    <span>{formatPrice(summary.subtotal)}</span>
                  </div>
                  {summary.discountTotal > 0 && (
                    <div className="flex justify-between font-medium text-[#333A34]">
                      <span>Discount</span>
                      <span>-{formatPrice(summary.discountTotal)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#77716F]">
                    <span>Delivery Fee</span>
                    <span className="font-semibold text-[#333A34]">
                      {deliveryCalc.is_free_delivery
                        ? 'FREE'
                        : formatPrice(deliveryCalc.delivery_fee)}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 sm:text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span className="min-w-0 break-words">{errorMsg}</span>
          </div>
        )}

        {/* Main Checkout Grid — min-w-0 on all columns prevents mobile select/file overflow */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left Column */}
          <div className="min-w-0 space-y-4 sm:space-y-6 lg:col-span-7">
            {/* 1. Delivery Information */}
            <section className="card-surface overflow-hidden p-4 sm:p-6">
              <div className="border-b border-[#F3E9E5] pb-3">
                <h2 className="font-display text-base font-bold text-[#333A34] sm:text-xl">
                  1. Delivery Information
                </h2>
                <p className="mt-0.5 text-xs text-[#77716F]">
                  Fill in your contact and delivery address below.
                </p>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Full Name <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    autoComplete="name"
                    value={form.customer_name}
                    onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                    placeholder="Enter your full name"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Phone Number <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={form.customer_phone}
                    onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                    placeholder="e.g. 012 345 678"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Delivery Zone <span className="text-[#CE7B88]">*</span>
                  </label>
                  <select
                    required
                    value={selectedZoneId}
                    onChange={(e) => handleZoneChange(e.target.value)}
                    className="input-field truncate pr-8"
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.zone_name} ({formatPrice(z.delivery_fee)})
                      </option>
                    ))}
                  </select>

                  {selectedZone && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8F6F0] px-3 py-2 text-xs text-[#333A34]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Truck className="h-3.5 w-3.5 shrink-0 text-[#333A34]" />
                        {selectedZone.estimated_days}
                      </span>
                      {deliveryCalc.is_free_delivery ? (
                        <span className="rounded-full bg-[#DCE8DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#333A34]">
                          Free Delivery Applied
                        </span>
                      ) : selectedZone.free_delivery_threshold ? (
                        <span className="text-[11px] text-[#77716F]">
                          Free over {formatPrice(selectedZone.free_delivery_threshold)}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Province / City <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.province}
                    onChange={(e) => setForm({ ...form, province: e.target.value })}
                    placeholder="e.g. Phnom Penh"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    District / Khan <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    placeholder="e.g. Chamkar Mon"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Commune / Sangkat <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.commune}
                    onChange={(e) => setForm({ ...form, commune: e.target.value })}
                    placeholder="e.g. Boeung Keng Kang 1"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Village / Phum <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.village}
                    onChange={(e) => setForm({ ...form, village: e.target.value })}
                    placeholder="e.g. Phum 2"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Street / House Number <span className="text-[#CE7B88]">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    value={form.street}
                    onChange={(e) => setForm({ ...form, street: e.target.value })}
                    placeholder="e.g. House 18, Street 310"
                    className="input-field"
                  />
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                    Delivery Note <span className="font-normal text-[#77716F]">(Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={form.delivery_instructions}
                    onChange={(e) =>
                      setForm({ ...form, delivery_instructions: e.target.value })
                    }
                    placeholder="Landmark, gate code, or call on arrival..."
                    className="input-field min-h-[72px]"
                  />
                </div>
              </div>
            </section>

            {/* 2. Payment Method */}
            <section className="card-surface overflow-hidden p-4 sm:p-6">
              <div className="border-b border-[#F3E9E5] pb-3">
                <h2 className="font-display text-base font-bold text-[#333A34] sm:text-xl">
                  2. Payment Method
                </h2>
                <p className="mt-0.5 text-xs text-[#77716F]">
                  Choose how you would like to pay for your order.
                </p>
              </div>

              {/* Clean Full-Width Radio Rows on Mobile, 2 Columns on Tablet/Desktop */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, payment_method: 'COD' })}
                  className={`flex w-full min-w-0 items-center gap-3 rounded-2xl border p-3.5 text-left transition-all sm:p-4 ${
                    form.payment_method === 'COD'
                      ? 'border-[#D17E8A] bg-[#F3E9E5]'
                      : 'border-[#ECE4DF] bg-white hover:bg-[#F8F6F0]'
                  }`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#333A34] shadow-sm">
                    <Banknote className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#333A34]">Cash on Delivery</p>
                    <p className="mt-0.5 text-xs leading-snug text-[#77716F]">
                      Pay cash when courier arrives
                    </p>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      form.payment_method === 'COD'
                        ? 'border-[#D17E8A] bg-[#D17E8A]'
                        : 'border-[#D5C8C2] bg-white'
                    }`}
                  >
                    {form.payment_method === 'COD' && (
                      <span className="h-2 w-2 rounded-full bg-white" />
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setForm({ ...form, payment_method: 'KHQR' })}
                  className={`flex w-full min-w-0 items-center gap-3 rounded-2xl border p-3.5 text-left transition-all sm:p-4 ${
                    form.payment_method === 'KHQR'
                      ? 'border-[#D17E8A] bg-[#F3E9E5]'
                      : 'border-[#ECE4DF] bg-white hover:bg-[#F8F6F0]'
                  }`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#333A34] shadow-sm">
                    <QrCode className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#333A34]">KHQR Bank Transfer</p>
                    <p className="mt-0.5 text-xs leading-snug text-[#77716F]">
                      ABA / ACLEDA / Bakong QR
                    </p>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      form.payment_method === 'KHQR'
                        ? 'border-[#D17E8A] bg-[#D17E8A]'
                        : 'border-[#D5C8C2] bg-white'
                    }`}
                  >
                    {form.payment_method === 'KHQR' && (
                      <span className="h-2 w-2 rounded-full bg-white" />
                    )}
                  </span>
                </button>
              </div>

              {/* KHQR Details Panel */}
              {form.payment_method === 'KHQR' && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mt-4 min-w-0 overflow-hidden rounded-2xl border border-[#ECE4DF] bg-[#FAF8F5] p-3.5 sm:p-5"
                >
                  <div className="flex flex-col gap-4 sm:grid sm:grid-cols-12 sm:items-center sm:gap-6">
                    <div className="flex flex-col items-center sm:col-span-5">
                      <div className="rounded-2xl border border-[#ECE4DF] bg-white p-2.5 shadow-sm">
                        <img
                          src={resolveAssetUrl(settings.khqr_image_url)}
                          alt="June Skincare Shop KHQR"
                          className="h-auto w-44 max-w-full rounded-xl object-contain sm:w-48"
                        />
                      </div>
                    </div>

                    <div className="min-w-0 space-y-3 sm:col-span-7">
                      <div className="rounded-xl border border-[#ECE4DF] bg-white p-3 text-center sm:text-left">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#77716F]">
                          Amount to Pay
                        </p>
                        <p className="mt-0.5 font-display text-2xl font-bold text-[#CE7B88]">
                          {formatPrice(finalTotal)}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#333A34]">
                          Account:{' '}
                          <strong>{settings.khqr_account_name || 'JUNE SKINCARE SHOP'}</strong>
                        </p>
                      </div>

                      <p className="text-xs leading-relaxed text-[#77716F]">
                        {settings.khqr_instructions}
                      </p>

                      <div className="min-w-0">
                        <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                          Transaction Reference{' '}
                          <span className="font-normal text-[#77716F]">(Optional now)</span>
                        </label>
                        <input
                          type="text"
                          value={form.transaction_reference}
                          onChange={(e) =>
                            setForm({ ...form, transaction_reference: e.target.value })
                          }
                          placeholder="e.g. ABA-83920194"
                          className="input-field bg-white"
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                          Upload Payment Receipt{' '}
                          <span className="font-normal text-[#77716F]">(JPG / PNG / PDF)</span>
                        </label>

                        {proofFile ? (
                          <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#BBD0BB] bg-[#DCE8DC]/50 px-3.5 py-2.5 text-xs">
                            <span className="min-w-0 flex-1 truncate font-semibold text-[#333A34]">
                              {proofFile.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setProofFile(null)}
                              className="shrink-0 rounded-lg bg-white p-1 text-[#333A34]"
                              aria-label="Remove file"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex min-h-[46px] w-full min-w-0 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-[#D4BFB6] bg-white px-4 py-2.5 text-xs font-semibold text-[#333A34] hover:bg-[#F3E9E5]/50">
                            <Upload className="h-4 w-4 shrink-0 text-[#D17E8A]" />
                            <span className="truncate">Tap to upload receipt screenshot</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,application/pdf"
                              onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>

                      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[#77716F]">
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#333A34]" />
                        <span>
                          You can also upload your payment receipt right after placing your order.
                        </span>
                      </p>
                    </div>
                  </div>
                </motion.div>
              )}
            </section>

            {/* 3. Telegram Order Updates Connection */}
            {hasAutoTelegramLink ? (
              <section className="card-surface overflow-hidden border-[#BBD0BB] bg-[#F5FAF5] p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#284730]">
                    <Send className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-[#284730] sm:text-base">
                      Telegram Order Updates Connected Automatically
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#3F6E4D]">
                      Your Telegram account{customer?.telegram_username ? ` (@${customer.telegram_username})` : ''} is verified. You will receive instant order confirmation, product images, and live delivery status updates in Telegram.
                    </p>
                  </div>
                </div>
              </section>
            ) : (
              <TelegramConnectCard
                checkoutSessionId={checkoutSessionId}
                onSessionCreated={setCheckoutSessionId}
                initialConnected={telegramConnected}
                onConnectedChange={(val) => setTelegramConnected(val)}
              />
            )}
          </div>

          {/* Right Order Summary Column */}
          <div className="min-w-0 lg:col-span-5">
            <div className="card-surface sticky top-20 p-4 sm:p-6">
              <h2 className="font-display text-base font-bold text-[#333A34] sm:text-xl">
                Order Summary
              </h2>

              <div className="mt-3.5 max-h-64 space-y-2.5 overflow-y-auto pr-1">
                {items.map((item) => (
                  <div
                    key={item.product_id}
                    className="flex min-w-0 items-center gap-3 rounded-xl border border-[#F3E9E5] bg-[#FAF8F5] p-2.5"
                  >
                    <img
                      src={resolveAssetUrl(item.image_url)}
                      alt={item.name}
                      className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain p-0.5 sm:h-14 sm:w-14"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#333A34] sm:text-sm">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-[#77716F] sm:text-xs">
                        Qty {item.quantity} × {formatPrice(item.effective_price)}
                      </p>
                    </div>
                    <p className="shrink-0 text-xs font-bold text-[#333A34] sm:text-sm">
                      {formatPrice(item.effective_price * item.quantity)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2 border-t border-[#ECE4DF] pt-4 text-xs sm:text-sm">
                <div className="flex justify-between text-[#77716F]">
                  <span>Product Subtotal</span>
                  <span className="font-medium text-[#333A34]">{formatPrice(summary.subtotal)}</span>
                </div>
                {summary.discountTotal > 0 && (
                  <div className="flex justify-between text-[#333A34]">
                    <span>Savings</span>
                    <span className="font-semibold text-[#CE7B88]">
                      -{formatPrice(summary.discountTotal)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#77716F]">
                  <span>Delivery Fee</span>
                  <span>
                    {deliveryCalc.is_free_delivery ? (
                      <span className="rounded-full bg-[#DCE8DC] px-2 py-0.5 text-[11px] font-bold text-[#333A34]">
                        FREE
                      </span>
                    ) : (
                      <span className="font-medium text-[#333A34]">
                        {formatPrice(deliveryCalc.delivery_fee)}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-[#77716F]">
                  <span>Payment Method</span>
                  <span className="font-semibold text-[#333A34]">{form.payment_method}</span>
                </div>
                <div className="flex justify-between text-[#77716F]">
                  <span>Telegram Updates</span>
                  <span
                    className={
                      telegramConnected
                        ? 'rounded-full bg-[#DCE8DC] px-2 py-0.5 text-[11px] font-semibold text-[#333A34]'
                        : 'text-[#77716F]'
                    }
                  >
                    {telegramConnected ? 'Connected' : 'Optional'}
                  </span>
                </div>

                <div className="flex items-baseline justify-between border-t border-[#ECE4DF] pt-3">
                  <span className="font-display text-base font-bold text-[#333A34] sm:text-lg">
                    Final Total
                  </span>
                  <span className="font-display text-xl font-bold text-[#CE7B88] sm:text-2xl">
                    {formatPrice(finalTotal)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="tap-scale mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D17E8A] px-6 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#BF6C78] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Placing Your Order...' : `Place Order — ${formatPrice(finalTotal)}`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </PageTransition>
  );
}
