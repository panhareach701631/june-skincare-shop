import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const CartContext = createContext(null);
const STORAGE_KEY = 'june_skincare_cart_v1';

function loadInitialCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(loadInitialCart);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [lastAddedAt, setLastAddedAt] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (_) {
      // ignore storage quota errors
    }
  }, [items]);

  const addItem = (product, quantity = 1) => {
    const qty = Math.max(1, Number(quantity) || 1);
    const maxStock = Number(product.stock_quantity ?? 99);
    if (maxStock <= 0) return false;

    setItems((prev) => {
      const idx = prev.findIndex((i) => i.product_id === product.id);
      const effectivePrice =
        product.discount_price !== null && product.discount_price !== undefined
          ? Number(product.discount_price)
          : Number(product.price);

      if (idx >= 0) {
        const next = [...prev];
        const newQty = Math.min(maxStock, next[idx].quantity + qty);
        next[idx] = {
          ...next[idx],
          quantity: newQty,
          stock_quantity: maxStock,
          price: Number(product.price),
          discount_price: product.discount_price !== null && product.discount_price !== undefined
            ? Number(product.discount_price)
            : null,
          effective_price: effectivePrice,
        };
        return next;
      }

      return [
        ...prev,
        {
          product_id: product.id,
          slug: product.slug,
          name: product.name,
          brand_name: product.brand_name || '',
          image_url: product.primary_image || product.images?.[0]?.image_url || '',
          price: Number(product.price),
          discount_price:
            product.discount_price !== null && product.discount_price !== undefined
              ? Number(product.discount_price)
              : null,
          effective_price: effectivePrice,
          stock_quantity: maxStock,
          quantity: Math.min(maxStock, qty),
        },
      ];
    });

    setLastAddedAt(Date.now());
    return true;
  };

  const updateQuantity = (productId, nextQty) => {
    const qty = Number(nextQty);
    if (qty <= 0) {
      removeItem(productId);
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.product_id === productId
          ? { ...item, quantity: Math.min(item.stock_quantity || 99, qty) }
          : item
      )
    );
  };

  const removeItem = (productId) => {
    setItems((prev) => prev.filter((item) => item.product_id !== productId));
  };

  const clearCart = () => setItems([]);

  const summary = useMemo(() => {
    let itemCount = 0;
    let originalSubtotal = 0;
    let subtotal = 0;
    let discountTotal = 0;

    for (const item of items) {
      itemCount += item.quantity;
      const orig = Number(item.price) * item.quantity;
      const eff = Number(item.effective_price) * item.quantity;
      originalSubtotal += orig;
      subtotal += eff;
      discountTotal += Math.max(0, orig - eff);
    }

    return {
      itemCount,
      originalSubtotal: Number(originalSubtotal.toFixed(2)),
      subtotal: Number(subtotal.toFixed(2)),
      discountTotal: Number(discountTotal.toFixed(2)),
    };
  }, [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        summary,
        isDrawerOpen,
        setIsDrawerOpen,
        lastAddedAt,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
