import React from 'react';
import { Link } from 'react-router-dom';
import { Plus, Minus, Trash2, ArrowRight, ShoppingBag } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { formatPrice, resolveAssetUrl } from '../api/client';
import PageTransition from '../components/common/PageTransition';

export default function CartPage() {
  const { items, summary, updateQuantity, removeItem } = useCart();

  if (items.length === 0) {
    return (
      <PageTransition>
        <div className="mx-auto max-w-2xl px-4 py-24 text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-sage-50 text-sage-600">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h1 className="font-display text-4xl font-semibold text-ink">Your shopping bag is empty</h1>
          <p className="mt-3 text-sm text-muted">
            Discover clean botanical skincare with effortless guest checkout — no account needed.
          </p>
          <Link to="/shop" className="btn-primary mt-8">
            Explore Skincare
          </Link>
        </div>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="font-display text-4xl font-semibold text-ink">Shopping Bag</h1>
        <p className="mt-1 text-sm text-muted">
          {summary.itemCount} item{summary.itemCount === 1 ? '' : 's'} ready for guest checkout.
        </p>

        <div className="mt-8 grid gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            {items.map((item) => (
              <div
                key={item.product_id}
                className="flex flex-col gap-4 rounded-2xl border border-sage-100 bg-white p-4 shadow-card sm:flex-row sm:items-center"
              >
                <Link to={`/product/${item.slug}`} className="shrink-0">
                  <img
                    src={resolveAssetUrl(item.image_url)}
                    alt={item.name}
                    className="h-24 w-24 rounded-xl object-cover bg-alabaster"
                  />
                </Link>

                <div className="flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    {item.brand_name || 'June Botanicals'}
                  </p>
                  <Link
                    to={`/product/${item.slug}`}
                    className="font-display text-xl font-semibold text-ink hover:text-sage-700"
                  >
                    {item.name}
                  </Link>
                  <div className="mt-1 flex items-baseline gap-2 text-sm">
                    <span className="font-semibold text-ink">
                      {formatPrice(item.effective_price)}
                    </span>
                    {item.discount_price && (
                      <span className="text-xs text-muted line-through">
                        {formatPrice(item.price)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                  <div className="inline-flex items-center rounded-full border border-sage-200">
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.product_id, item.quantity - 1)}
                      className="p-2 text-muted hover:text-ink"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[32px] text-center text-sm font-semibold">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.product_id, item.quantity + 1)}
                      className="p-2 text-muted hover:text-ink"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-base font-semibold text-ink">
                      {formatPrice(item.effective_price * item.quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItem(item.product_id)}
                      className="rounded-full p-1.5 text-muted hover:bg-red-50 hover:text-red-600"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4">
            <div className="sticky top-24 rounded-3xl border border-sage-100 bg-alabaster p-6">
              <h2 className="font-display text-2xl font-semibold text-ink">Order Summary</h2>
              <div className="mt-5 space-y-3 text-sm">
                <div className="flex justify-between text-muted">
                  <span>Original Price</span>
                  <span>{formatPrice(summary.originalSubtotal)}</span>
                </div>
                {summary.discountTotal > 0 && (
                  <div className="flex justify-between text-sage-700">
                    <span>Product Discounts</span>
                    <span>-{formatPrice(summary.discountTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between text-muted">
                  <span>Delivery Fee</span>
                  <span>Calculated at checkout</span>
                </div>
                <div className="flex justify-between border-t border-sage-200 pt-3 text-base font-semibold text-ink">
                  <span>Estimated Subtotal</span>
                  <span>{formatPrice(summary.subtotal)}</span>
                </div>
              </div>

              <Link to="/checkout" className="btn-primary mt-6 w-full py-3.5">
                Proceed to Guest Checkout
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/shop" className="btn-secondary mt-3 w-full py-2.5 text-xs">
                Continue Shopping
              </Link>
            </div>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
