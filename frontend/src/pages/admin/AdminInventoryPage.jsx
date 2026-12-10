import React, { useEffect, useMemo, useState } from 'react';
import { Search, Plus, Minus, Check, AlertTriangle, PackageCheck, X } from 'lucide-react';
import { api, getApiError, resolveAssetUrl } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { TableSkeleton } from '../../components/common/Skeletons';

export default function AdminInventoryPage() {
  const { showToast } = useToast();
  const [products, setProducts] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // all | low | out

  const loadInventory = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/products');
      const list = data.products || [];
      setProducts(list);
      const map = {};
      for (const p of list) {
        map[p.id] = {
          quantity: p.stock_quantity,
          low_stock_threshold: p.low_stock_threshold ?? 5,
        };
      }
      setDrafts(map);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load inventory.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  const stats = useMemo(() => {
    const total = products.length;
    const out = products.filter((p) => p.stock_quantity === 0).length;
    const low = products.filter(
      (p) => p.stock_quantity > 0 && p.stock_quantity <= p.low_stock_threshold
    ).length;
    return { total, low, out, healthy: Math.max(0, total - low - out) };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchQuery =
        !q || p.name?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q);
      if (!matchQuery) return false;
      if (filterMode === 'out') return p.stock_quantity === 0;
      if (filterMode === 'low') return p.stock_quantity <= p.low_stock_threshold;
      return true;
    });
  }, [products, search, filterMode]);

  const adjustDraft = (productId, delta) => {
    setDrafts((prev) => {
      const cur = prev[productId] || { quantity: 0, low_stock_threshold: 5 };
      return {
        ...prev,
        [productId]: {
          ...cur,
          quantity: Math.max(0, Number(cur.quantity || 0) + delta),
        },
      };
    });
  };

  const setDraftField = (productId, field, value) => {
    const num = value === '' ? '' : Math.max(0, parseInt(value, 10) || 0);
    setDrafts((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] || { quantity: 0, low_stock_threshold: 5 }),
        [field]: num,
      },
    }));
  };

  const saveStock = async (product) => {
    const draft = drafts[product.id];
    if (!draft || draft.quantity === '') {
      showToast('Enter a valid whole number for stock quantity.', 'error');
      return;
    }
    setSavingId(product.id);
    try {
      const { data } = await api.patch(`/admin/products/${product.id}/inventory`, {
        quantity: Number(draft.quantity),
        low_stock_threshold: Number(draft.low_stock_threshold ?? 5),
      });
      setProducts((prev) =>
        prev.map((item) =>
          item.id === product.id
            ? {
                ...item,
                stock_quantity: data.inventory.quantity,
                low_stock_threshold: data.inventory.low_stock_threshold,
              }
            : item
        )
      );
      showToast(`Updated stock for ${product.name}.`);
    } catch (err) {
      showToast(getApiError(err, 'Failed to update stock.'), 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
          Inventory & Stock Alerts
        </h1>
        <p className="text-xs text-[#647268] sm:text-sm">
          Tap + or - to adjust stock quantities and low-stock alert thresholds.
        </p>
      </div>

      {/* 2-Column Mobile KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`admin-card p-4 text-left ${
            filterMode === 'all' ? 'border-[#3F6E4D] ring-2 ring-[#DCE8DC]' : ''
          }`}
        >
          <p className="text-xs text-[#647268]">Total Products</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#1F2922]">{stats.total}</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('low')}
          className={`admin-card p-4 text-left ${
            filterMode === 'low' ? 'border-amber-400 ring-2 ring-amber-100' : ''
          }`}
        >
          <p className="flex items-center gap-1 text-xs text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" /> Low Stock
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#1F2922]">
            {stats.low + stats.out}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('out')}
          className={`admin-card p-4 text-left ${
            filterMode === 'out' ? 'border-red-300 ring-2 ring-red-100' : ''
          }`}
        >
          <p className="text-xs text-red-700">Out of Stock</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#1F2922]">{stats.out}</p>
        </button>

        <div className="admin-card p-4">
          <p className="flex items-center gap-1 text-xs text-[#3F6E4D]">
            <PackageCheck className="h-3.5 w-3.5" /> Healthy Stock
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#1F2922]">{stats.healthy}</p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647268]" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product name or SKU..."
          className="admin-input pl-10 pr-9"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#647268]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={5} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="admin-card p-10 text-center text-sm text-[#647268]">
          No inventory items match this filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const draft = drafts[p.id] || {
              quantity: p.stock_quantity,
              low_stock_threshold: p.low_stock_threshold,
            };
            const isDirty =
              Number(draft.quantity) !== Number(p.stock_quantity) ||
              Number(draft.low_stock_threshold) !== Number(p.low_stock_threshold);
            const isLow = p.stock_quantity <= p.low_stock_threshold;

            return (
              <div
                key={p.id}
                className="admin-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={resolveAssetUrl(p.primary_image)}
                    alt={p.name}
                    className="h-12 w-12 shrink-0 rounded-xl border border-[#E8EFE9] bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#1F2922]">{p.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#647268]">
                      <span>SKU: {p.sku}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          p.stock_quantity === 0
                            ? 'bg-red-100 text-red-700'
                            : isLow
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#E5F0E7] text-[#213D29]'
                        }`}
                      >
                        Current: {p.stock_quantity}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Easy Mobile Tap Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8EFE9] pt-3 sm:border-0 sm:pt-0">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-xl border border-[#D7E3DA] bg-white">
                      <button
                        type="button"
                        onClick={() => adjustDraft(p.id, -1)}
                        className="flex h-10 w-10 items-center justify-center text-[#1F2922] hover:bg-[#F3F8F4]"
                        aria-label="Decrease stock"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="number"
                        min="0"
                        value={draft.quantity}
                        onChange={(e) => setDraftField(p.id, 'quantity', e.target.value)}
                        className="w-16 border-x border-[#E8EFE9] py-2 text-center text-sm font-bold text-[#1F2922] focus:outline-none"
                        aria-label="Stock quantity"
                      />
                      <button
                        type="button"
                        onClick={() => adjustDraft(p.id, 1)}
                        className="flex h-10 w-10 items-center justify-center text-[#1F2922] hover:bg-[#F3F8F4]"
                        aria-label="Increase stock"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-[#647268]">
                      <span>Alert ≤</span>
                      <input
                        type="number"
                        min="0"
                        value={draft.low_stock_threshold}
                        onChange={(e) => setDraftField(p.id, 'low_stock_threshold', e.target.value)}
                        className="h-10 w-14 rounded-xl border border-[#D7E3DA] bg-white text-center text-xs font-semibold text-[#1F2922] focus:border-[#3F6E4D] focus:outline-none"
                        aria-label="Low stock alert threshold"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!isDirty || savingId === p.id}
                    onClick={() => saveStock(p)}
                    className={`min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold ${
                      isDirty
                        ? 'bg-[#3F6E4D] text-white hover:bg-[#335B3F]'
                        : 'bg-[#F1F5F2] text-[#647268]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Check className="h-3.5 w-3.5" />
                      {savingId === p.id ? 'Saving...' : 'Save'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
