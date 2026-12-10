import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Truck } from 'lucide-react';
import { api, formatPrice, getApiError } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

const EMPTY_ZONE = {
  province: '',
  zone_name: '',
  delivery_fee: '2.00',
  free_delivery_threshold: '50.00',
  estimated_days: '1-2 business days',
  is_enabled: true,
};

export default function AdminDeliveryPage() {
  const { showToast } = useToast();
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_ZONE);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadZones = () => {
    setLoading(true);
    api
      .get('/admin/delivery/zones')
      .then(({ data }) => setZones(data.zones || []))
      .catch((err) => showToast(getApiError(err, 'Failed to load delivery zones.'), 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadZones();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setFormError('');
    setForm(EMPTY_ZONE);
    setModalOpen(true);
  };

  const openEdit = (z) => {
    setEditing(z);
    setFormError('');
    setForm({
      province: z.province,
      zone_name: z.zone_name,
      delivery_fee: String(z.delivery_fee),
      free_delivery_threshold:
        z.free_delivery_threshold !== null ? String(z.free_delivery_threshold) : '',
      estimated_days: z.estimated_days || '1-2 business days',
      is_enabled: Boolean(z.is_enabled),
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    const fee = Number(form.delivery_fee);
    if (!form.province.trim() || !form.zone_name.trim() || Number.isNaN(fee) || fee < 0) {
      setFormError('Province, zone name, and a valid delivery fee ($0 or higher) are required.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/admin/delivery/zones/${editing.id}`, form);
        showToast('Delivery zone updated.');
      } else {
        await api.post('/admin/delivery/zones', form);
        showToast('Delivery zone created.');
      }
      setModalOpen(false);
      loadZones();
    } catch (err) {
      const msg = getApiError(err, 'Failed to save delivery zone.');
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (z) => {
    try {
      await api.put(`/admin/delivery/zones/${z.id}`, {
        ...z,
        is_enabled: !z.is_enabled,
      });
      showToast(`${z.zone_name} ${!z.is_enabled ? 'enabled' : 'disabled'}.`);
      loadZones();
    } catch (err) {
      showToast(getApiError(err, 'Failed to toggle zone.'), 'error');
    }
  };

  const handleDelete = async (z) => {
    if (!window.confirm(`Delete delivery zone "${z.zone_name}"?`)) return;
    try {
      await api.delete(`/admin/delivery/zones/${z.id}`);
      showToast('Delivery zone deleted.');
      loadZones();
    } catch (err) {
      showToast(getApiError(err, 'Failed to delete zone.'), 'error');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            Delivery Zones & Fees
          </h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Configure provinces, delivery fees, and free-shipping thresholds for checkout.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="admin-btn-primary text-xs sm:text-sm">
          <Plus className="h-4 w-4" /> Add Zone
        </button>
      </div>

      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={5} />
        </div>
      ) : (
        <>
          {/* Mobile Delivery Zone Cards */}
          <div className="space-y-3 md:hidden">
            {zones.map((z) => (
              <div key={z.id} className="admin-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-bold text-[#1F2922]">
                      {z.zone_name}
                    </p>
                    <p className="text-xs text-[#647268]">
                      {z.province} • {z.estimated_days}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggle(z)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      z.is_enabled
                        ? 'bg-[#E5F0E7] text-[#213D29]'
                        : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {z.is_enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F7FAF8] p-3 text-xs">
                  <div>
                    <span className="text-[#647268]">Delivery Fee</span>
                    <p className="mt-0.5 font-bold text-[#1F2922]">{formatPrice(z.delivery_fee)}</p>
                  </div>
                  <div>
                    <span className="text-[#647268]">Free Over</span>
                    <p className="mt-0.5 font-semibold text-[#3F6E4D]">
                      {z.free_delivery_threshold !== null
                        ? formatPrice(z.free_delivery_threshold)
                        : 'None'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(z)}
                    className="admin-btn-soft min-h-[38px] py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(z)}
                    className="tap-scale inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-red-200 bg-white py-1.5 text-xs font-semibold text-red-600"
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
                    <th className="px-5 py-3.5">Province</th>
                    <th className="px-4 py-3.5">Zone Name</th>
                    <th className="px-4 py-3.5">Fee</th>
                    <th className="px-4 py-3.5">Free Threshold</th>
                    <th className="px-4 py-3.5">Est. Time</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EFE9]">
                  {zones.map((z) => (
                    <tr key={z.id} className="hover:bg-[#F9FCFA]">
                      <td className="px-5 py-3.5 font-semibold text-[#1F2922]">{z.province}</td>
                      <td className="px-4 py-3.5 text-[#1F2922]">{z.zone_name}</td>
                      <td className="px-4 py-3.5 font-semibold text-[#1F2922]">
                        {formatPrice(z.delivery_fee)}
                      </td>
                      <td className="px-4 py-3.5 text-[#647268]">
                        {z.free_delivery_threshold !== null
                          ? formatPrice(z.free_delivery_threshold)
                          : 'None'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#647268]">{z.estimated_days}</td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggle(z)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            z.is_enabled
                              ? 'bg-[#E5F0E7] text-[#213D29]'
                              : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {z.is_enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(z)}
                            className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(z)}
                            className="tap-scale inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit: ${editing.zone_name}` : 'Add Delivery Zone'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Province *
              </label>
              <input
                required
                type="text"
                value={form.province}
                onChange={(e) => setForm({ ...form, province: e.target.value })}
                placeholder="Phnom Penh"
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Zone Name *
              </label>
              <input
                required
                type="text"
                value={form.zone_name}
                onChange={(e) => setForm({ ...form, zone_name: e.target.value })}
                placeholder="Inner City"
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Delivery Fee ($) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={form.delivery_fee}
                onChange={(e) => setForm({ ...form, delivery_fee: e.target.value })}
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Free Delivery Over ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.free_delivery_threshold}
                onChange={(e) => setForm({ ...form, free_delivery_threshold: e.target.value })}
                placeholder="Optional"
                className="admin-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
              Estimated Delivery Time
            </label>
            <input
              type="text"
              value={form.estimated_days}
              onChange={(e) => setForm({ ...form, estimated_days: e.target.value })}
              className="admin-input"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1F2922]">
            <input
              type="checkbox"
              checked={form.is_enabled}
              onChange={(e) => setForm({ ...form, is_enabled: e.target.checked })}
              className="h-4 w-4 rounded"
            />
            Zone is enabled at checkout
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="admin-btn-primary text-xs">
              <Truck className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Zone'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
