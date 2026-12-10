import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Upload, Search, FolderPlus, X } from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

const EMPTY_FORM = {
  name: '',
  sku: '',
  category_id: '',
  brand_id: '',
  price: '',
  discount_price: '',
  stock_quantity: '20',
  low_stock_threshold: '5',
  volume_ml: '',
  skin_type: 'All Skin Types',
  short_description: '',
  description: '',
  ingredients: '',
  benefits: '',
  usage_instructions: '',
  is_featured: false,
  is_new_arrival: false,
  is_best_seller: false,
};

export default function AdminProductsPage() {
  const { showToast } = useToast();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [uploadFiles, setUploadFiles] = useState([]);
  const [saving, setSaving] = useState(false);

  // Quick category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prodRes, taxRes] = await Promise.all([
        api.get('/admin/products'),
        api.get('/admin/products/taxonomy'),
      ]);
      setProducts(prodRes.data.products || []);
      setCategories(taxRes.data.categories || []);
      setBrands(taxRes.data.brands || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load products.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = !categoryFilter || p.category_id === categoryFilter;
      const matchSearch =
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.brand_name?.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [products, search, categoryFilter]);

  const openCreate = () => {
    setEditing(null);
    setFormError('');
    setForm({
      ...EMPTY_FORM,
      category_id: categories[0]?.id || '',
      brand_id: brands[0]?.id || '',
    });
    setUploadFiles([]);
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setFormError('');
    setForm({
      name: p.name || '',
      sku: p.sku || '',
      category_id: p.category_id || '',
      brand_id: p.brand_id || '',
      price: String(p.price ?? ''),
      discount_price:
        p.discount_price !== null && p.discount_price !== undefined
          ? String(p.discount_price)
          : '',
      stock_quantity: String(p.stock_quantity ?? 0),
      low_stock_threshold: String(p.low_stock_threshold ?? 5),
      volume_ml: p.volume_ml || '',
      skin_type: p.skin_type || 'All Skin Types',
      short_description: p.short_description || '',
      description: p.description || '',
      ingredients: p.ingredients || '',
      benefits: p.benefits || '',
      usage_instructions: p.usage_instructions || '',
      is_featured: Boolean(p.is_featured),
      is_new_arrival: Boolean(p.is_new_arrival),
      is_best_seller: Boolean(p.is_best_seller),
    });
    setUploadFiles([]);
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');

    const priceNum = Number(form.price);
    const discNum = form.discount_price !== '' ? Number(form.discount_price) : null;
    if (!form.name.trim() || !form.description.trim()) {
      setFormError('Product name and description are required.');
      return;
    }
    if (Number.isNaN(priceNum) || priceNum < 0) {
      setFormError('Please enter a valid non-negative price.');
      return;
    }
    if (discNum !== null && (Number.isNaN(discNum) || discNum < 0 || discNum > priceNum)) {
      setFormError('Discount price must be between $0 and the regular price.');
      return;
    }

    setSaving(true);
    try {
      let productId;
      if (editing) {
        const { data } = await api.put(`/admin/products/${editing.id}`, form);
        productId = data.product.id;
      } else {
        const { data } = await api.post('/admin/products', form);
        productId = data.product.id;
      }

      if (uploadFiles.length > 0 && productId) {
        const fd = new FormData();
        uploadFiles.forEach((f) => fd.append('images', f));
        await api.post(`/admin/products/${productId}/images`, fd);
      }

      showToast(editing ? 'Product updated.' : 'Product added.');
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      const msg = getApiError(err, 'Failed to save product.');
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p) => {
    if (!window.confirm(`Remove "${p.name}" from active store catalog?`)) return;
    try {
      await api.delete(`/admin/products/${p.id}`);
      showToast('Product removed from storefront.');
      loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Failed to delete product.'), 'error');
    }
  };

  const handleRemoveImage = async (productId, imageId) => {
    try {
      await api.delete(`/admin/products/${productId}/images/${imageId}`);
      setEditing((prev) =>
        prev ? { ...prev, images: prev.images.filter((i) => i.id !== imageId) } : prev
      );
      showToast('Image removed.');
      loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Failed to remove image.'), 'error');
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSavingCat(true);
    try {
      const { data } = await api.post('/admin/products/categories', { name: newCatName.trim() });
      setCategories((prev) => [...prev, data.category]);
      setNewCatName('');
      setCatModalOpen(false);
      showToast(`Category "${data.category.name}" created.`);
    } catch (err) {
      showToast(getApiError(err, 'Could not create category.'), 'error');
    } finally {
      setSavingCat(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">Products</h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Add, edit, price, and organize your skincare catalog.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="admin-btn-secondary px-3 text-xs"
          >
            <FolderPlus className="h-4 w-4 text-[#3F6E4D]" />
            Category
          </button>
          <button type="button" onClick={openCreate} className="admin-btn-primary px-4 text-xs sm:text-sm">
            <Plus className="h-4 w-4" />
            Add Product
          </button>
        </div>
      </div>

      {/* Search & Category Filter */}
      <div className="grid gap-2.5 sm:grid-cols-12">
        <div className="relative sm:col-span-8">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647268]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products or SKU..."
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
        <div className="sm:col-span-4">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="admin-input"
          >
            <option value="">All Categories ({products.length})</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={5} />
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="admin-card p-10 text-center">
          <p className="text-sm text-[#647268]">No products match your search.</p>
        </div>
      ) : (
        <>
          {/* Mobile Product Cards */}
          <div className="space-y-3 md:hidden">
            {filteredProducts.map((p) => (
              <div key={p.id} className="admin-card p-3.5">
                <div className="flex gap-3">
                  <img
                    src={resolveAssetUrl(p.primary_image)}
                    alt={p.name}
                    className="h-16 w-16 shrink-0 rounded-xl border border-[#E8EFE9] bg-white object-contain p-1"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#1F2922]">
                      {p.name}
                    </p>
                    <p className="mt-0.5 text-xs text-[#647268]">
                      {p.category_name || 'Uncategorized'} • SKU: {p.sku}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-sm font-bold text-[#1F2922]">
                          {formatPrice(p.discount_price !== null ? p.discount_price : p.price)}
                        </span>
                        {p.discount_price !== null && (
                          <span className="text-xs text-[#647268] line-through">
                            {formatPrice(p.price)}
                          </span>
                        )}
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.stock_quantity <= p.low_stock_threshold
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#E5F0E7] text-[#213D29]'
                        }`}
                      >
                        {p.stock_quantity} in stock
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E8EFE9] pt-3">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="admin-btn-soft min-h-[38px] py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p)}
                    className="tap-scale inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="admin-card hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7FAF8] text-xs uppercase text-[#647268]">
                  <tr>
                    <th className="px-5 py-3.5">Product</th>
                    <th className="px-4 py-3.5">Category / Brand</th>
                    <th className="px-4 py-3.5">Price</th>
                    <th className="px-4 py-3.5">Stock</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EFE9]">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F9FCFA]">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <img
                            src={resolveAssetUrl(p.primary_image)}
                            alt={p.name}
                            className="h-12 w-12 shrink-0 rounded-xl border border-[#E8EFE9] bg-white object-contain p-0.5"
                          />
                          <div>
                            <p className="font-semibold text-[#1F2922]">{p.name}</p>
                            <p className="text-xs text-[#647268]">SKU: {p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#647268]">
                        <p className="font-medium text-[#1F2922]">{p.category_name || '—'}</p>
                        <p>{p.brand_name || '—'}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        {p.discount_price !== null ? (
                          <div>
                            <p className="font-semibold text-[#3F6E4D]">
                              {formatPrice(p.discount_price)}
                            </p>
                            <p className="text-xs text-[#647268] line-through">
                              {formatPrice(p.price)}
                            </p>
                          </div>
                        ) : (
                          <p className="font-semibold text-[#1F2922]">{formatPrice(p.price)}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            p.stock_quantity <= p.low_stock_threshold
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-[#E5F0E7] text-[#213D29]'
                          }`}
                        >
                          {p.stock_quantity} in stock
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            className="tap-scale inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Product' : 'Add New Product'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Product Name *
              </label>
              <input
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="admin-input"
                placeholder="e.g. Gentle Hydrating Cleanser"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Category</label>
              <select
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                className="admin-input"
              >
                <option value="">Select Category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Brand</label>
              <select
                value={form.brand_id}
                onChange={(e) => setForm({ ...form, brand_id: e.target.value })}
                className="admin-input"
              >
                <option value="">Select Brand</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Regular Price ($) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="admin-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Discount Price ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.discount_price}
                onChange={(e) => setForm({ ...form, discount_price: e.target.value })}
                placeholder="Optional sale price"
                className="admin-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Stock Quantity *
              </label>
              <input
                required
                type="number"
                min="0"
                value={form.stock_quantity}
                onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                className="admin-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                SKU & Size
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  placeholder="Auto SKU"
                  className="admin-input"
                />
                <input
                  type="text"
                  value={form.volume_ml}
                  onChange={(e) => setForm({ ...form, volume_ml: e.target.value })}
                  placeholder="e.g. 50ml"
                  className="admin-input"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
              Product Description *
            </label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="admin-input"
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Ingredients</label>
              <textarea
                rows={2}
                value={form.ingredients}
                onChange={(e) => setForm({ ...form, ingredients: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Benefits</label>
              <textarea
                rows={2}
                value={form.benefits}
                onChange={(e) => setForm({ ...form, benefits: e.target.value })}
                className="admin-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">How to Use</label>
            <textarea
              rows={2}
              value={form.usage_instructions}
              onChange={(e) => setForm({ ...form, usage_instructions: e.target.value })}
              className="admin-input"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs font-medium text-[#1F2922]">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_featured}
                onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                className="h-4 w-4 rounded"
              />
              Featured
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_new_arrival}
                onChange={(e) => setForm({ ...form, is_new_arrival: e.target.checked })}
                className="h-4 w-4 rounded"
              />
              New Arrival
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_best_seller}
                onChange={(e) => setForm({ ...form, is_best_seller: e.target.checked })}
                className="h-4 w-4 rounded"
              />
              Best Seller
            </label>
          </div>

          {/* Product Images */}
          <div className="rounded-2xl border border-[#DCE6DE] bg-[#F7FAF8] p-4">
            <label className="mb-2 block text-xs font-semibold text-[#1F2922]">
              Product Images
            </label>
            {editing?.images && editing.images.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2.5">
                {editing.images.map((img) => (
                  <div
                    key={img.id}
                    className="relative h-16 w-16 overflow-hidden rounded-xl border border-[#DCE6DE] bg-white"
                  >
                    <img
                      src={resolveAssetUrl(img.image_url)}
                      alt=""
                      className="h-full w-full object-contain p-0.5"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(editing.id, img.id)}
                      className="absolute right-1 top-1 rounded-full bg-white/95 p-1 text-red-600 shadow"
                      aria-label="Delete image"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#BBD5C0] bg-white px-4 py-3 text-xs font-medium text-[#647268] hover:border-[#3F6E4D]">
              <Upload className="h-4 w-4 text-[#3F6E4D]" />
              <span>
                {uploadFiles.length > 0
                  ? `${uploadFiles.length} image(s) selected`
                  : 'Tap to upload photos (JPG, PNG, WEBP)'}
              </span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setUploadFiles(Array.from(e.target.files || []))}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="admin-btn-primary text-xs">
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Category Modal */}
      <Modal
        isOpen={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="New Category"
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleCreateCategory} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
              Category Name *
            </label>
            <input
              required
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. Masks & Scrubs"
              className="admin-input"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingCat} className="admin-btn-primary text-xs">
              {savingCat ? 'Creating...' : 'Create Category'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
