import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api/client';
import PageTransition from '../components/common/PageTransition';
import ProductCard from '../components/common/ProductCard';
import { ProductGridSkeleton } from '../components/common/Skeletons';

export default function ShopPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [category, setCategory] = useState(searchParams.get('category') || '');
  const [brand, setBrand] = useState(searchParams.get('brand') || '');
  const [minPrice, setMinPrice] = useState(searchParams.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') || '');
  const [sort, setSort] = useState(searchParams.get('sort') || 'featured');
  const [inStockOnly, setInStockOnly] = useState(searchParams.get('inStock') === 'true');
  const [newArrival, setNewArrival] = useState(searchParams.get('newArrival') === 'true');
  const [bestSeller, setBestSeller] = useState(searchParams.get('bestSeller') === 'true');

  useEffect(() => {
    api.get('/products/meta/filters').then(({ data }) => {
      setCategories(data.categories || []);
      setBrands(data.brands || []);
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      const params = { sort, limit: 48 };
      if (search.trim()) params.search = search.trim();
      if (category) params.category = category;
      if (brand) params.brand = brand;
      if (minPrice !== '') params.minPrice = minPrice;
      if (maxPrice !== '') params.maxPrice = maxPrice;
      if (inStockOnly) params.inStock = 'true';
      if (newArrival) params.newArrival = 'true';
      if (bestSeller) params.bestSeller = 'true';

      api
        .get('/products', { params })
        .then(({ data }) => {
          setProducts(data.items || []);
          setTotal(data.pagination?.total || 0);
        })
        .finally(() => setLoading(false));
    }, 180);

    return () => clearTimeout(timer);
  }, [search, category, brand, minPrice, maxPrice, sort, inStockOnly, newArrival, bestSeller]);

  const clearFilters = () => {
    setSearch('');
    setCategory('');
    setBrand('');
    setMinPrice('');
    setMaxPrice('');
    setSort('featured');
    setInStockOnly(false);
    setNewArrival(false);
    setBestSeller(false);
    setSearchParams({});
  };

  const hasActiveFilters = Boolean(
    search || category || brand || minPrice || maxPrice || inStockOnly || newArrival || bestSeller
  );

  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl px-3.5 py-5 sm:px-6 sm:py-8">
        <div className="mb-4 flex items-center justify-between sm:mb-6">
          <div>
            <h1 className="font-display text-xl font-bold text-[#222623] sm:text-3xl">
              Shop Skincare
            </h1>
            <p className="text-xs text-[#77716F] sm:text-sm">
              {total} product{total === 1 ? '' : 's'} available
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE4DF] bg-white px-3.5 py-2 text-xs font-semibold text-[#333A34] md:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
          </button>
        </div>

        {/* Search Bar + Responsive Filters */}
        <div className="mb-6 space-y-3 sm:rounded-2xl sm:border sm:border-[#ECE4DF] sm:bg-white sm:p-4 sm:shadow-card">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77716F]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products..."
              className="w-full rounded-2xl border border-transparent bg-[#F1F0EE] py-3 pl-11 pr-10 text-sm text-[#333A34] placeholder:text-[#77716F] focus:border-[#E2D4CD] focus:bg-white focus:outline-none sm:border-[#E2D4CD] sm:bg-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#77716F] hover:text-[#333A34]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className={`${showMobileFilters ? 'block' : 'hidden'} space-y-3 rounded-2xl border border-[#ECE4DF] bg-white p-3.5 md:block md:border-0 md:p-0`}>
            <div className="grid gap-2.5 md:grid-cols-8">
              <div className="md:col-span-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="input-field"
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="input-field"
                >
                  <option value="">All Brands</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.slug}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 md:col-span-2">
                <input
                  type="number"
                  min="0"
                  placeholder="Min $"
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  className="input-field px-3"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Max $"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  className="input-field px-3"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="input-field"
                >
                  <option value="featured">Sort: Popular</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="bestseller">Sort: Best Sellers</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="name_asc">Name: A to Z</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F3E9E5] pt-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3 text-[#77716F]">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="h-4 w-4 rounded border-[#E2D4CD]"
                  />
                  In Stock Only
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newArrival}
                    onChange={(e) => setNewArrival(e.target.checked)}
                    className="h-4 w-4 rounded border-[#E2D4CD]"
                  />
                  New Arrivals
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={bestSeller}
                    onChange={(e) => setBestSeller(e.target.checked)}
                    className="h-4 w-4 rounded border-[#E2D4CD]"
                  />
                  Best Sellers
                </label>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 font-semibold text-[#CE7B88] hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Product Grid: 2 cards in one row on mobile */}
        {loading ? (
          <ProductGridSkeleton count={8} />
        ) : products.length === 0 ? (
          <div className="rounded-2xl border border-[#ECE4DF] bg-white px-6 py-14 text-center">
            <SlidersHorizontal className="mx-auto h-7 w-7 text-[#77716F]" />
            <h3 className="mt-3 font-display text-lg font-bold text-[#333A34]">
              No matching products found
            </h3>
            <p className="mt-1 text-xs text-[#77716F] sm:text-sm">
              Try adjusting your search or clearing filters.
            </p>
            <button type="button" onClick={clearFilters} className="btn-secondary mt-4">
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
