import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, X, RefreshCw } from 'lucide-react';
import { api, readCache, writeCache } from '../api/client';
import PageTransition from '../components/common/PageTransition';
import ProductCard from '../components/common/ProductCard';
import { ProductGridSkeleton } from '../components/common/Skeletons';
import { useSettings } from '../context/SettingsContext';

export default function HomePage() {
  const { settings } = useSettings();
  const cachedHome = useMemo(() => readCache('home_catalog', 5 * 60 * 1000), []);
  const [bestSellers, setBestSellers] = useState(cachedHome?.bestSellers || []);
  const [allProducts, setAllProducts] = useState(cachedHome?.allProducts || []);
  const [categories, setCategories] = useState(cachedHome?.categories || []);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(!cachedHome);
  const [refreshing, setRefreshing] = useState(false);

  const loadCatalog = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      const [bestRes, allRes, metaRes] = await Promise.all([
        api.get('/products', { params: { bestSeller: 'true', limit: 4 } }),
        api.get('/products', { params: { sort: 'featured', limit: 48 } }),
        api.get('/products/meta/filters'),
      ]);
      const payload = {
        bestSellers: bestRes.data.items || [],
        allProducts: allRes.data.items || [],
        categories: metaRes.data.categories || [],
      };
      setBestSellers(payload.bestSellers);
      setAllProducts(payload.allProducts);
      setCategories(payload.categories);
      writeCache('home_catalog', payload);
    } catch (_) {
      // Keep cached data if network is waking up
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog({ silent: Boolean(cachedHome) });
  }, [loadCatalog, cachedHome]);

  const displayedProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProducts.filter((p) => {
      const matchCategory = !selectedCategory || p.category_slug === selectedCategory;
      const matchSearch =
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.brand_name?.toLowerCase().includes(q) ||
        p.category_name?.toLowerCase().includes(q);
      return matchCategory && matchSearch;
    });
  }, [allProducts, selectedCategory, searchQuery]);

  const isFiltering = Boolean(searchQuery.trim() || selectedCategory);

  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl space-y-6 px-3.5 py-4 sm:space-y-10 sm:px-6 sm:py-8">
        {/* Top Search Bar + Quick Refresh Button */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77716F]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              className="w-full rounded-2xl border border-transparent bg-[#F1F0EE] py-3 pl-11 pr-10 text-base text-[#333A34] placeholder:text-[#77716F] focus:border-[#E2D4CD] focus:bg-white focus:outline-none sm:border-[#ECE4DF] sm:bg-white sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#77716F] hover:text-[#333A34]"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadCatalog({ silent: false })}
            title="Refresh latest products & stock"
            aria-label="Refresh products"
            className="tap-scale inline-flex h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-[#ECE4DF] bg-white px-3.5 text-xs font-semibold text-[#333A34] hover:bg-[#F3E9E5] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 text-[#D17E8A] ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{refreshing ? 'Updating...' : 'Refresh'}</span>
          </button>
        </div>

        {/* Clean Welcome Banner (Desktop/Tablet so mobile stays focused on Search + 2-Column Products) */}
        <section className="hidden rounded-3xl border border-[#ECE4DF] bg-[#F3E9E5] px-8 py-8 sm:block">
          <div className="max-w-2xl space-y-3">
            <span className="inline-block rounded-full bg-[#DCE8DC] px-3 py-1 text-xs font-semibold text-[#333A34]">
              {settings.shop_name || 'June Skincare Shop'}
            </span>
            <h1 className="font-display text-3xl font-bold leading-tight text-[#333A34] lg:text-4xl">
              Everyday skincare, simple and easy to shop.
            </h1>
            <p className="text-sm leading-relaxed text-[#77716F] sm:text-base">
              Browse our gentle cleansers, body lotions, serums, and sunscreens. Order as a guest with Cash on Delivery or KHQR and get instant updates on Telegram.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link to="/shop" className="btn-primary">
                Shop All Products
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/track" className="btn-secondary">
                Track My Order
              </Link>
            </div>
          </div>
        </section>

        {/* Horizontal Scrollable Category Chips on Mobile / Wrapped on Desktop */}
        <section aria-label="Product categories">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 sm:min-h-[40px] sm:px-4 sm:text-sm ${
                selectedCategory === ''
                  ? 'bg-[#E8D5CE] text-[#333A34]'
                  : 'border border-[#ECE4DF] bg-white text-[#77716F] hover:bg-[#F3E9E5] hover:text-[#333A34]'
              }`}
            >
              All
            </button>

            {categories.map((cat) => {
              const active = selectedCategory === cat.slug;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(active ? '' : cat.slug)}
                  className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 sm:min-h-[40px] sm:px-4 sm:text-sm ${
                    active
                      ? 'bg-[#E8D5CE] text-[#333A34]'
                      : 'border border-[#ECE4DF] bg-white text-[#77716F] hover:bg-[#F3E9E5] hover:text-[#333A34]'
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
        </section>

        {/* Popular Products (2 cards in one row on mobile!) */}
        {!isFiltering && (
          <section>
            <div className="mb-3.5 flex items-center justify-between sm:mb-5">
              <h2 className="font-display text-lg font-bold text-[#222623] sm:text-2xl">
                Popular Products
              </h2>
              <Link
                to="/shop?bestSeller=true"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#77716F] hover:text-[#333A34] sm:text-sm"
              >
                See all <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </Link>
            </div>

            {loading ? (
              <ProductGridSkeleton count={4} />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                {bestSellers.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </section>
        )}

        {/* All Products Section (2 cards in one row on mobile!) */}
        <section id="all-products">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 sm:mb-5">
            <div>
              <h2 className="font-display text-lg font-bold text-[#222623] sm:text-2xl">
                {searchQuery.trim()
                  ? `Search Results (${displayedProducts.length})`
                  : selectedCategory
                  ? categories.find((c) => c.slug === selectedCategory)?.name || 'Products'
                  : 'All Products'}
              </h2>
            </div>
            {isFiltering && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('');
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-[#CE7B88] hover:underline sm:text-sm"
              >
                Reset
              </button>
            )}
          </div>

          {loading ? (
            <ProductGridSkeleton count={8} />
          ) : displayedProducts.length === 0 ? (
            <div className="rounded-2xl border border-[#ECE4DF] bg-white p-8 text-center">
              <p className="text-sm text-[#77716F]">No matching products found.</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('');
                  setSearchQuery('');
                }}
                className="btn-primary mt-4"
              >
                Show All Products
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {displayedProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      </div>
    </PageTransition>
  );
}
