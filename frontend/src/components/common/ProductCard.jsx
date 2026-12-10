import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { formatPrice, resolveAssetUrl } from '../../api/client';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';

export default function ProductCard({ product }) {
  const { addItem } = useCart();
  const { showToast } = useToast();
  const [justAdded, setJustAdded] = useState(false);

  const hasDiscount =
    product.discount_price !== null &&
    product.discount_price !== undefined &&
    Number(product.discount_price) < Number(product.price);
  const outOfStock = Number(product.stock_quantity) <= 0;

  const handleAdd = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (outOfStock) return;
    const ok = addItem(product, 1);
    if (ok) {
      setJustAdded(true);
      showToast(`Added ${product.name} to cart`);
      setTimeout(() => setJustAdded(false), 1100);
    }
  };

  return (
    <article className="product-card flex h-full flex-col rounded-2xl border border-[#EAE6E1] bg-white p-2.5 shadow-card hover:shadow-soft sm:p-3.5">
      <Link
        to={`/product/${product.slug}`}
        className="relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-[#F2EFEA] bg-[#FAFAFA] p-2"
      >
        <img
          src={resolveAssetUrl(product.primary_image)}
          alt={product.name}
          loading="lazy"
          className="h-full w-full rounded-lg object-contain"
        />
        {hasDiscount && !outOfStock && (
          <span className="absolute left-2 top-2 rounded-full bg-[#F3E9E5] px-2 py-0.5 text-[10px] font-semibold text-[#333A34]">
            Sale
          </span>
        )}
        {outOfStock && (
          <span className="absolute left-2 top-2 rounded-full bg-[#F2F2F2] px-2 py-0.5 text-[10px] font-semibold text-[#77716F]">
            Out of Stock
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col pt-2.5 sm:pt-3">
        <Link
          to={`/product/${product.slug}`}
          className="line-clamp-2 min-h-[2.4rem] font-display text-sm font-semibold leading-snug text-[#222623] transition-colors duration-150 hover:text-[#77716F] sm:min-h-[2.6rem] sm:text-[15px]"
        >
          {product.name}
        </Link>

        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-1">
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-bold text-[#CE7B88] sm:text-[17px]">
              {formatPrice(hasDiscount ? product.discount_price : product.price)}
            </span>
            {hasDiscount && (
              <span className="text-[11px] font-medium text-[#77716F] line-through sm:text-xs">
                {formatPrice(product.price)}
              </span>
            )}
          </div>

          {!outOfStock && (
            <span className="hidden rounded-full bg-[#DCE8DC] px-2 py-0.5 text-[10px] font-semibold text-[#333A34] sm:inline-block">
              In Stock
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={outOfStock}
          onClick={handleAdd}
          className={`mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.96] sm:mt-3 sm:min-h-[42px] sm:text-sm ${
            justAdded
              ? 'bg-[#DCE8DC] text-[#333A34]'
              : outOfStock
              ? 'bg-[#F2F2F2] text-[#77716F]'
              : 'bg-[#D17E8A] text-white hover:bg-[#BF6C78]'
          }`}
        >
          {justAdded ? (
            <>
              <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              Added
            </>
          ) : outOfStock ? (
            'Out of Stock'
          ) : (
            'Add to Cart'
          )}
        </button>
      </div>
    </article>
  );
}
