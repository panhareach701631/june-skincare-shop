import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  ArrowLeft,
  Droplets,
  Sparkles,
  BookOpen,
  FlaskConical,
} from 'lucide-react';
import { api, formatPrice, resolveAssetUrl } from '../api/client';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import PageTransition from '../components/common/PageTransition';
import ProductCard from '../components/common/ProductCard';
import { DetailSkeleton } from '../components/common/Skeletons';

export default function ProductDetailPage() {
  const { slug } = useParams();
  const { addItem, setIsDrawerOpen } = useCart();
  const { showToast } = useToast();

  const [product, setProduct] = useState(null);
  const [selectedImage, setSelectedImage] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    setQuantity(1);
    api
      .get(`/products/${slug}`)
      .then(({ data }) => {
        setProduct(data);
        setSelectedImage(data.primary_image || data.images?.[0]?.image_url || '');
      })
      .catch(() => setError('Product not found.'))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) return <DetailSkeleton />;

  if (error || !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="font-display text-3xl font-semibold text-ink">Product not found</h1>
        <p className="mt-2 text-sm text-muted">This product may have been archived or moved.</p>
        <Link to="/shop" className="btn-primary mt-6">
          Return to Shop
        </Link>
      </div>
    );
  }

  const hasDiscount =
    product.discount_price !== null &&
    product.discount_price !== undefined &&
    Number(product.discount_price) < Number(product.price);
  const outOfStock = Number(product.stock_quantity) <= 0;

  const handleAddToCart = () => {
    if (outOfStock) return;
    addItem(product, quantity);
    showToast(`Added ${quantity} x ${product.name} to your bag`);
    setIsDrawerOpen(true);
  };

  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          to="/shop"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-sage-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Collection
        </Link>

        <div className="grid gap-10 lg:grid-cols-12">
          {/* Image Gallery */}
          <div className="space-y-4 lg:col-span-6">
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-3xl border border-sage-100 bg-[#F8FAF8] p-2 sm:aspect-square">
              <motion.img
                key={selectedImage}
                initial={{ opacity: 0.5 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.25 }}
                src={resolveAssetUrl(selectedImage)}
                alt={product.name}
                className="max-h-full max-w-full rounded-2xl object-contain"
              />
            </div>

            {product.images && product.images.length > 1 && (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {product.images.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImage(img.image_url)}
                    className={`flex h-20 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 bg-[#F8FAF8] p-1 transition-all ${
                      selectedImage === img.image_url
                        ? 'border-sage-600 ring-2 ring-sage-100'
                        : 'border-sage-100 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={resolveAssetUrl(img.image_url)}
                      alt={img.alt_text || product.name}
                      className="h-full w-full rounded-lg object-contain"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Details */}
          <div className="flex flex-col lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-widest text-sage-600">
              <span>{product.brand_name || 'June Botanicals'}</span>
              {product.category_name && (
                <>
                  <span>•</span>
                  <Link to={`/shop?category=${product.category_slug}`} className="hover:underline">
                    {product.category_name}
                  </Link>
                </>
              )}
            </div>

            <h1 className="mt-2 font-display text-4xl font-semibold leading-tight text-ink sm:text-5xl">
              {product.name}
            </h1>

            <div className="mt-4 flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-semibold text-ink">
                {formatPrice(hasDiscount ? product.discount_price : product.price)}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-lg text-muted line-through">
                    {formatPrice(product.price)}
                  </span>
                  <span className="rounded-full bg-[#B86B4B]/10 px-3 py-1 text-xs font-semibold text-[#B86B4B]">
                    Save {formatPrice(product.price - product.discount_price)}
                  </span>
                </>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${
                  outOfStock
                    ? 'bg-[#F3E9E5] text-[#77716F]'
                    : 'bg-[#DCE8DC] text-[#333A34]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {outOfStock
                  ? 'Currently Out of Stock'
                  : `In Stock (${product.stock_quantity} available)`}
              </span>
              {product.volume_ml && (
                <span className="rounded-full border border-[#ECE4DF] bg-white px-3 py-1 text-[#77716F]">
                  Size: {product.volume_ml}
                </span>
              )}
              {product.skin_type && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#ECE4DF] bg-white px-3 py-1 text-[#77716F]">
                  <Droplets className="h-3 w-3 text-[#333A34]" />
                  {product.skin_type}
                </span>
              )}
            </div>

            <div className="mt-6 space-y-2.5 text-sm leading-relaxed text-muted">
              {String(product.description || '')
                .split('\n')
                .filter((line) => line.trim() !== '')
                .map((line, i) => {
                  const trimmed = line.trim();
                  if (trimmed.startsWith('•')) {
                    const body = trimmed.replace(/^•\s*/, '');
                    const colonIdx = body.indexOf(':');
                    return (
                      <div key={i} className="flex items-start gap-2.5 pl-1">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sage-500" />
                        <span>
                          {colonIdx > 0 && colonIdx < 48 ? (
                            <>
                              <strong className="font-semibold text-ink">
                                {body.slice(0, colonIdx)}:
                              </strong>
                              {body.slice(colonIdx + 1)}
                            </>
                          ) : (
                            body
                          )}
                        </span>
                      </div>
                    );
                  }
                  if (trimmed.endsWith(':')) {
                    return (
                      <p key={i} className="pt-2 text-xs font-semibold uppercase tracking-wider text-sage-800">
                        {trimmed}
                      </p>
                    );
                  }
                  return <p key={i}>{trimmed}</p>;
                })}
            </div>

            {/* Quantity & Add to Cart */}
            <div className="mt-8 flex flex-wrap items-center gap-4 border-y border-sage-100 py-6">
              <div className="inline-flex items-center rounded-full border border-sage-200 bg-white px-2 py-1">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="rounded-full p-2 text-muted hover:bg-sage-50 hover:text-ink"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-[40px] text-center text-sm font-semibold text-ink">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) => Math.min(Math.max(1, product.stock_quantity), q + 1))
                  }
                  disabled={outOfStock}
                  className="rounded-full p-2 text-muted hover:bg-sage-50 hover:text-ink disabled:opacity-40"
                  aria-label="Increase quantity"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={outOfStock}
                onClick={handleAddToCart}
                className="btn-primary flex-1 py-3.5 text-sm"
              >
                <ShoppingBag className="h-4 w-4" />
                {outOfStock ? 'Out of Stock' : `Add to Bag — ${formatPrice(product.effective_price * quantity)}`}
              </motion.button>
            </div>

            {/* Detailed Skincare Info Cards */}
            <div className="mt-6 space-y-4">
              {product.benefits && (
                <div className="rounded-2xl border border-[#ECE4DF] bg-white p-4">
                  <h3 className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-[#333A34]">
                    <Sparkles className="h-3.5 w-3.5 text-[#333A34]" />
                    Key Benefits
                  </h3>
                  <div className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#77716F]">
                    {product.benefits}
                  </div>
                </div>
              )}

              {product.usage_instructions && (
                <div className="rounded-2xl border border-[#ECE4DF] bg-white p-4">
                  <h3 className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-[#333A34]">
                    <BookOpen className="h-3.5 w-3.5 text-[#333A34]" />
                    How to Use
                  </h3>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#77716F]">
                    {product.usage_instructions}
                  </p>
                </div>
              )}

              {product.ingredients && (
                <div className="rounded-2xl border border-[#ECE4DF] bg-white p-4">
                  <h3 className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-[#333A34]">
                    <FlaskConical className="h-3.5 w-3.5 text-[#333A34]" />
                    Key Ingredients
                  </h3>
                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-[#77716F]">
                    {product.ingredients}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Related Products */}
        {product.related_products && product.related_products.length > 0 && (
          <section className="mt-14 border-t border-[#ECE4DF] pt-10">
            <h2 className="mb-5 font-display text-xl font-bold text-[#222623] sm:text-2xl">
              Related Products
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {product.related_products.map((rel) => (
                <ProductCard key={rel.id} product={rel} />
              ))}
            </div>
          </section>
        )}
      </div>
    </PageTransition>
  );
}
