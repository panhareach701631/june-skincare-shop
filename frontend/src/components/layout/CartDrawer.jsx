import React from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Plus, Minus, Trash2, ShoppingBag, ArrowRight } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatPrice, resolveAssetUrl } from '../../api/client';

export default function CartDrawer() {
  const { items, summary, isDrawerOpen, setIsDrawerOpen, updateQuantity, removeItem } = useCart();

  return (
    <AnimatePresence>
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setIsDrawerOpen(false)}
            className="fixed inset-0 bg-[#333A34]/30"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#ECE4DF] px-5 py-4">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-[#333A34]" />
                <h2 className="font-display text-lg font-bold text-[#333A34]">
                  Shopping Cart ({summary.itemCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#77716F] hover:bg-[#F3E9E5] hover:text-[#333A34]"
                aria-label="Close cart"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3E9E5] text-[#333A34]">
                  <ShoppingBag className="h-6 w-6" />
                </div>
                <h3 className="font-display text-lg font-bold text-[#333A34]">Your cart is empty</h3>
                <p className="mt-1.5 text-sm text-[#77716F]">
                  Add your favorite skincare products to get started.
                </p>
                <Link
                  to="/shop"
                  onClick={() => setIsDrawerOpen(false)}
                  className="btn-primary mt-5"
                >
                  Browse Products
                </Link>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8F6F0] p-4">
                  {items.map((item) => (
                    <div
                      key={item.product_id}
                      className="flex gap-3 rounded-2xl border border-[#ECE4DF] bg-white p-3"
                    >
                      <img
                        src={resolveAssetUrl(item.image_url)}
                        alt={item.name}
                        className="h-20 w-20 shrink-0 rounded-xl bg-white object-contain p-1"
                      />
                      <div className="flex flex-1 flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/product/${item.slug}`}
                            onClick={() => setIsDrawerOpen(false)}
                            className="line-clamp-2 text-sm font-semibold text-[#333A34] hover:text-[#77716F]"
                          >
                            {item.name}
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeItem(item.product_id)}
                            className="rounded-lg p-1 text-[#77716F] hover:bg-red-50 hover:text-red-600"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-auto flex items-center justify-between pt-2">
                          <div className="inline-flex items-center rounded-xl border border-[#E2D4CD] bg-white">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product_id, item.quantity - 1)}
                              className="p-2 text-[#77716F] hover:text-[#333A34]"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[28px] text-center text-xs font-bold text-[#333A34]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product_id, item.quantity + 1)}
                              className="p-2 text-[#77716F] hover:text-[#333A34]"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <p className="text-sm font-bold text-[#333A34]">
                            {formatPrice(item.effective_price * item.quantity)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-[#ECE4DF] bg-white px-5 py-5">
                  <div className="space-y-1.5 text-sm">
                    {summary.discountTotal > 0 && (
                      <div className="flex justify-between text-[#333A34]">
                        <span>Savings</span>
                        <span className="font-semibold">-{formatPrice(summary.discountTotal)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-bold text-[#333A34]">
                      <span>Subtotal</span>
                      <span>{formatPrice(summary.subtotal)}</span>
                    </div>
                    <p className="text-xs text-[#77716F]">
                      Delivery fee is calculated at checkout.
                    </p>
                  </div>

                  <div className="mt-4 flex flex-col gap-2.5">
                    <Link
                      to="/checkout"
                      onClick={() => setIsDrawerOpen(false)}
                      className="btn-primary w-full"
                    >
                      Proceed to Checkout
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to="/cart"
                      onClick={() => setIsDrawerOpen(false)}
                      className="btn-secondary w-full"
                    >
                      View Full Cart
                    </Link>
                  </div>
                </div>
              </>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
