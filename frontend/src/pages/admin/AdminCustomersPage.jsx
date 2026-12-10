import React, { useEffect, useState } from 'react';
import {
  Search,
  Phone,
  MapPin,
  Send,
  Eye,
  ShoppingBag,
  X,
  Shield,
  Clock,
  Pencil,
  Trash2,
  LogOut,
  Save,
  AlertTriangle,
} from 'lucide-react';
import { api, formatPrice, getApiError, resolveAssetUrl } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

const ACCOUNT_STATUS_STYLE = {
  active: 'bg-[#E5F0E7] text-[#213D29]',
  suspended: 'bg-amber-50 text-amber-800',
  disabled: 'bg-red-50 text-red-700',
};

function formatCustomerPhone(phone) {
  if (!phone || String(phone).startsWith('tg_')) return 'Telegram Only';
  return phone;
}

export default function AdminCustomersPage() {
  const { showToast } = useToast();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  // Edit Customer Modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    default_province: '',
    account_status: 'active',
    new_password: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Customer Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadCustomers = () => {
    setLoading(true);
    api
      .get('/admin/customers', { params: search.trim() ? { search: search.trim() } : {} })
      .then(({ data }) => setCustomers(data.customers || []))
      .catch((err) => showToast(getApiError(err, 'Failed to load customers.'), 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(loadCustomers, 180);
    return () => clearTimeout(t);
  }, [search]);

  const openCustomerHistory = async (customerId) => {
    setSelectedId(customerId);
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/admin/customers/${customerId}`);
      setDetail(data);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load customer history.'), 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const openEditModal = (customer) => {
    setEditTarget(customer);
    setEditForm({
      full_name: customer.full_name || '',
      email: customer.email || '',
      phone: customer.phone && !String(customer.phone).startsWith('tg_') ? customer.phone : '',
      default_province: customer.default_province || '',
      account_status: customer.account_status || 'active',
      new_password: '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      const payload = {
        full_name: editForm.full_name.trim(),
        email: editForm.email.trim(),
        default_province: editForm.default_province.trim(),
        account_status: editForm.account_status,
      };
      if (editForm.phone.trim()) {
        payload.phone = editForm.phone.trim();
      }
      if (editForm.new_password.trim()) {
        payload.new_password = editForm.new_password.trim();
      }

      const { data } = await api.put(`/admin/customers/${editTarget.id}`, payload);
      showToast(`Updated customer "${data.customer.full_name}".`);
      setEditTarget(null);
      loadCustomers();
      if (selectedId === editTarget.id) {
        openCustomerHistory(editTarget.id);
      }
    } catch (err) {
      showToast(getApiError(err, 'Could not update customer.'), 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAccountStatusChange = async (customerId, nextStatus) => {
    setUpdatingStatus(true);
    try {
      await api.patch(`/admin/customers/${customerId}/status`, { account_status: nextStatus });
      showToast(`Customer account marked as ${nextStatus}.`);
      setDetail((prev) =>
        prev ? { ...prev, customer: { ...prev.customer, account_status: nextStatus } } : prev
      );
      setCustomers((prev) =>
        prev.map((c) => (c.id === customerId ? { ...c, account_status: nextStatus } : c))
      );
    } catch (err) {
      showToast(getApiError(err, 'Could not update customer status.'), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleRevokeSessions = async (customerId) => {
    setRevokingSessions(true);
    try {
      const { data } = await api.post(`/admin/customers/${customerId}/revoke-sessions`);
      showToast(`Signed out customer from ${data.revoked_count} active session(s).`);
    } catch (err) {
      showToast(getApiError(err, 'Could not revoke sessions.'), 'error');
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/customers/${deleteTarget.id}`);
      showToast(`Deleted customer "${deleteTarget.full_name}".`);
      setDeleteTarget(null);
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
        setDetail(null);
      }
      loadCustomers();
    } catch (err) {
      showToast(getApiError(err, 'Could not delete customer.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
          Customer Accounts & Control
        </h1>
        <p className="text-xs text-[#647268] sm:text-sm">
          Edit customer profiles, reset passwords, suspend/disable accounts, force sign-out, or delete customers.
        </p>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647268]" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, phone, Telegram username, or province..."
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
      ) : customers.length === 0 ? (
        <div className="admin-card p-10 text-center text-sm text-[#647268]">
          No customers found yet. Customers are saved automatically when orders are placed or accounts are created.
        </div>
      ) : (
        <>
          {/* Mobile Customer Cards */}
          <div className="space-y-3 md:hidden">
            {customers.map((c) => (
              <div key={c.id} className="admin-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-display text-base font-bold text-[#1F2922]">
                        {c.full_name}
                      </p>
                      {c.telegram_connected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F0E7] px-2 py-0.5 text-[10px] font-semibold text-[#213D29]">
                          <Send className="h-2.5 w-2.5" /> Telegram
                        </span>
                      )}
                      {c.account_status && c.account_status !== 'active' && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            ACCOUNT_STATUS_STYLE[c.account_status] || ACCOUNT_STATUS_STYLE.active
                          }`}
                        >
                          {c.account_status}
                        </span>
                      )}
                    </div>
                    {(c.email || c.telegram_username) && (
                      <p className="mt-0.5 truncate text-xs text-[#647268]">
                        {c.email || `@${c.telegram_username}`}
                      </p>
                    )}
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[#647268]">
                      <Phone className="h-3 w-3 shrink-0 text-[#3F6E4D]" />
                      {formatCustomerPhone(c.phone)}
                      {c.default_province ? ` • ${c.default_province}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-base font-bold text-[#3F6E4D]">
                      {formatPrice(c.total_spent)}
                    </p>
                    <p className="text-[11px] text-[#647268]">
                      {c.total_orders} order{c.total_orders === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 border-t border-[#E8EFE9] pt-3">
                  <button
                    type="button"
                    onClick={() => openCustomerHistory(c.id)}
                    className="admin-btn-soft min-h-[38px] px-2 py-1.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="admin-btn-secondary min-h-[38px] px-2 py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#3F6E4D]" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(c)}
                    className="tap-scale inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-red-200 bg-white px-2 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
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
                    <th className="px-5 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">Contact</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Orders</th>
                    <th className="px-4 py-3.5">Total Spent</th>
                    <th className="px-4 py-3.5">Last Activity</th>
                    <th className="px-5 py-3.5 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EFE9]">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-[#F9FCFA]">
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#1F2922]">{c.full_name}</span>
                          {c.telegram_connected && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F0E7] px-2 py-0.5 text-[10px] font-semibold text-[#213D29]">
                              <Send className="h-2.5 w-2.5" />
                              {c.telegram_username ? `@${c.telegram_username}` : 'Linked'}
                            </span>
                          )}
                        </div>
                        {c.default_province && (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-[#647268]">
                            <MapPin className="h-3 w-3" /> {c.default_province}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#1F2922]">
                        <p>{formatCustomerPhone(c.phone)}</p>
                        {c.email && <p className="text-[#647268]">{c.email}</p>}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                            ACCOUNT_STATUS_STYLE[c.account_status || 'active'] ||
                            ACCOUNT_STATUS_STYLE.active
                          }`}
                        >
                          {c.account_status || 'active'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#1F2922]">{c.total_orders}</td>
                      <td className="px-4 py-3.5 font-semibold text-[#3F6E4D]">
                        {formatPrice(c.total_spent)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#647268]">
                        {c.last_order_at
                          ? new Date(c.last_order_at).toLocaleDateString()
                          : c.last_login_at
                            ? new Date(c.last_login_at).toLocaleDateString()
                            : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCustomerHistory(c.id)}
                            className="admin-btn-secondary min-h-[34px] px-2.5 py-1 text-xs"
                            title="View Details & History"
                          >
                            <Eye className="h-3.5 w-3.5" /> View
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="admin-btn-soft min-h-[34px] px-2.5 py-1 text-xs"
                            title="Edit Customer"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="tap-scale inline-flex min-h-[34px] items-center justify-center rounded-xl border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                            title="Delete Customer"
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

      {/* Customer Detail, Status & History Modal */}
      <Modal
        isOpen={Boolean(selectedId)}
        onClose={() => {
          setSelectedId(null);
          setDetail(null);
        }}
        title={detail?.customer ? detail.customer.full_name : 'Customer Profile'}
        maxWidth="max-w-2xl"
      >
        {detailLoading || !detail ? (
          <TableSkeleton rows={4} />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#F5FAF6] p-4 text-xs sm:grid-cols-4">
              <div>
                <p className="text-[#647268]">Phone</p>
                <p className="mt-0.5 font-semibold text-[#1F2922]">
                  {formatCustomerPhone(detail.customer.phone)}
                </p>
              </div>
              <div>
                <p className="text-[#647268]">Email / Telegram</p>
                <p className="mt-0.5 truncate font-semibold text-[#1F2922]">
                  {detail.customer.email ||
                    (detail.customer.telegram_username
                      ? `@${detail.customer.telegram_username}`
                      : 'Guest')}
                </p>
              </div>
              <div>
                <p className="text-[#647268]">Total Orders</p>
                <p className="mt-0.5 font-semibold text-[#1F2922]">
                  {detail.customer.total_orders}
                </p>
              </div>
              <div>
                <p className="text-[#647268]">Lifetime Spend</p>
                <p className="mt-0.5 font-bold text-[#3F6E4D]">
                  {formatPrice(detail.customer.total_spent)}
                </p>
              </div>
            </div>

            {/* Admin Account Control Bar */}
            <div className="space-y-3 rounded-2xl border border-[#E4ECE6] bg-white p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#1F2922]">
                  <Shield className="h-4 w-4 text-[#3F6E4D]" />
                  Account Status:
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] capitalize ${
                      ACCOUNT_STATUS_STYLE[detail.customer.account_status || 'active'] ||
                      ACCOUNT_STATUS_STYLE.active
                    }`}
                  >
                    {detail.customer.account_status || 'active'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['active', 'suspended', 'disabled'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingStatus || (detail.customer.account_status || 'active') === st}
                      onClick={() => handleAccountStatusChange(detail.customer.id, st)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors disabled:opacity-40 ${
                        st === 'active'
                          ? 'border-[#BBD5C0] bg-[#E5F0E7] text-[#213D29]'
                          : st === 'suspended'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      Set {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[#E8EFE9] pt-2.5">
                <button
                  type="button"
                  onClick={() => openEditModal(detail.customer)}
                  className="admin-btn-soft min-h-[34px] px-3 py-1 text-xs"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit Customer
                </button>
                <button
                  type="button"
                  disabled={revokingSessions}
                  onClick={() => handleRevokeSessions(detail.customer.id)}
                  className="admin-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {revokingSessions ? 'Signing Out...' : 'Force Logout Devices'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(detail.customer)}
                  className="tap-scale ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>

            {detail.customer.default_address && (
              <div className="rounded-2xl border border-[#E4ECE6] p-3.5 text-xs">
                <p className="font-semibold text-[#647268]">Default Delivery Address</p>
                <p className="mt-1 text-[#1F2922]">
                  {[
                    detail.customer.default_address.street,
                    detail.customer.default_address.village,
                    detail.customer.default_address.commune,
                    detail.customer.default_address.district,
                    detail.customer.default_address.province,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              </div>
            )}

            <div className="space-y-3">
              <h4 className="flex items-center gap-1.5 font-display text-sm font-bold text-[#1F2922]">
                <ShoppingBag className="h-4 w-4 text-[#3F6E4D]" />
                Order History ({detail.orders.length})
              </h4>

              {detail.orders.length === 0 ? (
                <p className="text-xs text-[#647268]">No orders found for this customer.</p>
              ) : (
                detail.orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="space-y-2.5 rounded-2xl border border-[#E4ECE6] bg-white p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-display text-sm font-bold text-[#1F2922]">
                          #{ord.order_number}
                        </span>
                        <span className="ml-2 text-[11px] text-[#647268]">
                          {new Date(ord.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="text-sm font-bold text-[#1F2922]">
                        {formatPrice(ord.total)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <StatusBadge status={ord.order_status} type="order" />
                      <StatusBadge status={ord.payment_status} type="payment" />
                      <span className="rounded-full bg-[#F7FAF8] px-2 py-0.5 text-[11px] text-[#647268]">
                        {ord.payment_method}
                      </span>
                    </div>

                    <div className="space-y-1.5 border-t border-[#E8EFE9] pt-2">
                      {ord.items.map((item, idx) => (
                        <div key={idx} className="flex items-center gap-2.5 text-xs">
                          <img
                            src={resolveAssetUrl(item.product_image_url)}
                            alt={item.product_name}
                            className="h-8 w-8 rounded-lg border border-[#E8EFE9] object-contain p-0.5"
                          />
                          <span className="min-w-0 flex-1 truncate text-[#1F2922]">
                            {item.product_name} × {item.quantity}
                          </span>
                          <span className="font-medium text-[#1F2922]">
                            {formatPrice(item.line_total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            {detail.login_history && detail.login_history.length > 0 && (
              <div className="space-y-2 border-t border-[#E8EFE9] pt-4">
                <h4 className="flex items-center gap-1.5 font-display text-sm font-bold text-[#1F2922]">
                  <Clock className="h-4 w-4 text-[#3F6E4D]" />
                  Recent Login History ({detail.login_history.length})
                </h4>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {detail.login_history.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7FAF8] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#1F2922]">
                        {log.auth_method === 'telegram_mini_app' ||
                        log.auth_method === 'telegram_miniapp'
                          ? 'Telegram Mini App'
                          : 'Password Login'}
                        <span className="ml-2 text-[#647268]">({log.status})</span>
                      </span>
                      <span className="text-[11px] text-[#647268]">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit Customer Modal */}
      <Modal
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit Customer — ${editTarget?.full_name || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Full Name *</label>
            <input
              required
              type="text"
              value={editForm.full_name}
              onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              className="admin-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Email</label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                placeholder="customer@email.com"
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Phone</label>
              <input
                type="tel"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                placeholder="012 345 678"
                className="admin-input"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Province</label>
              <input
                type="text"
                value={editForm.default_province}
                onChange={(e) => setEditForm({ ...editForm, default_province: e.target.value })}
                placeholder="Phnom Penh"
                className="admin-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Account Status
              </label>
              <select
                value={editForm.account_status}
                onChange={(e) => setEditForm({ ...editForm, account_status: e.target.value })}
                className="admin-input"
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
              Reset Password <span className="font-normal text-[#647268]">(Optional)</span>
            </label>
            <input
              type="password"
              minLength={6}
              value={editForm.new_password}
              onChange={(e) => setEditForm({ ...editForm, new_password: e.target.value })}
              placeholder="Leave blank to keep current password"
              className="admin-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingEdit} className="admin-btn-primary text-xs">
              <Save className="h-3.5 w-3.5" />
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Customer Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Customer Account"
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <p className="font-semibold">Delete &ldquo;{deleteTarget.full_name}&rdquo;?</p>
                <p className="mt-1 leading-relaxed">
                  This permanently deletes this customer&apos;s account, login sessions, and login
                  history. Products, settings, and historical sales totals remain protected.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="admin-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="tap-scale inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
