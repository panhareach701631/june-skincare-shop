import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Eye,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { api, formatPrice, getApiError } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useLiveSync } from '../../hooks/useLiveSync';
import LiveRefreshBar from '../../components/common/LiveRefreshBar';
import StatusBadge from '../../components/common/StatusBadge';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

export default function AdminPaymentsPage() {
  const { showToast } = useToast();
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({
    khqr_submitted_count: 0,
    pending_count: 0,
    collected_count: 0,
    collected_total: 0,
    rejected_count: 0,
  });
  const [loading, setLoading] = useState(true);
  const [methodFilter, setMethodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [updatingId, setUpdatingId] = useState(null);

  // Full Payment Control Modal
  const [manageTarget, setManageTarget] = useState(null);
  const [manageForm, setManageForm] = useState({
    status: 'verified',
    transaction_reference: '',
    note: '',
    rejection_reason: '',
    auto_confirm_order: true,
  });

  const loadPayments = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      const params = {};
      if (methodFilter) params.method = methodFilter;
      if (statusFilter) params.status = statusFilter;
      try {
        const { data } = await api.get('/admin/payments', { params });
        setPayments(data.payments || []);
        if (data.summary) setSummary(data.summary);
      } catch (err) {
        if (!silent) showToast(getApiError(err, 'Failed to load payments.'), 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [methodFilter, statusFilter, showToast]
  );

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const { isLive, lastUpdated, refreshing, triggerRefresh } = useLiveSync({
    scope: 'admin',
    onSync: loadPayments,
    onEvent: (evt, payload) => {
      if (evt === 'payment_submitted' && payload?.order_number) {
        showToast(`New KHQR proof submitted for #${payload.order_number}!`);
      }
    },
  });

  const handleReview = async (orderId, payload) => {
    setUpdatingId(orderId);
    try {
      await api.patch(`/admin/payments/${orderId}/review`, payload);
      showToast(`Payment updated to "${payload.status}". Customer notified if linked.`);
      setRejectTarget(null);
      setRejectReason('');
      setManageTarget(null);
      loadPayments();
    } catch (err) {
      showToast(getApiError(err, 'Failed to update payment status.'), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const openManageModal = (payment) => {
    setManageTarget(payment);
    setManageForm({
      status:
        payment.status === 'pending' || payment.status === 'submitted'
          ? payment.payment_method === 'KHQR'
            ? 'verified'
            : 'paid'
          : payment.status,
      transaction_reference: payment.transaction_reference || '',
      note: payment.notes || '',
      rejection_reason: payment.rejection_reason || '',
      auto_confirm_order: payment.order_status === 'pending',
    });
  };

  const openProof = async (payment) => {
    setPreviewTitle(`Payment Proof — #${payment.order_number}`);
    if (payment.proof_access_url && /^https?:\/\//i.test(payment.proof_access_url)) {
      setPreviewUrl(payment.proof_access_url);
      return;
    }
    try {
      const res = await api.get(`/admin/payments/${payment.id}/proof`, { responseType: 'blob' });
      setPreviewUrl(URL.createObjectURL(res.data));
    } catch (err) {
      showToast(getApiError(err, 'Could not load payment proof.'), 'error');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            Payments & Receipt Control
          </h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Verify KHQR bank transfers, confirm COD cash collections, edit references, and notify customers.
          </p>
        </div>
        <LiveRefreshBar
          isLive={isLive}
          refreshing={refreshing}
          lastUpdated={lastUpdated}
          onRefresh={triggerRefresh}
        />
      </div>

      {/* 2-Column Mobile / 4-Column Desktop KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="admin-card p-3.5 sm:p-4">
          <p className="text-xs text-[#647268]">KHQR Proof To Review</p>
          <p className="mt-1 font-display text-xl font-bold text-amber-700 sm:text-2xl">
            {summary.khqr_submitted_count}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">Receipts waiting review</p>
        </div>
        <div className="admin-card p-3.5 sm:p-4">
          <p className="text-xs text-[#647268]">Pending Payments</p>
          <p className="mt-1 font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            {summary.pending_count}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">Unpaid COD / KHQR</p>
        </div>
        <div className="admin-card p-3.5 sm:p-4">
          <p className="text-xs text-[#647268]">Verified & Paid Total</p>
          <p className="mt-1 font-display text-xl font-bold text-[#3F6E4D] sm:text-2xl">
            {formatPrice(summary.collected_total)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">{summary.collected_count} completed</p>
        </div>
        <div className="admin-card p-3.5 sm:p-4">
          <p className="text-xs text-[#647268]">Rejected</p>
          <p className="mt-1 font-display text-xl font-bold text-red-700 sm:text-2xl">
            {summary.rejected_count}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">Needs customer retry</p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[#DCE6DE] bg-[#F3F8F4] px-4 py-3 text-xs text-[#213D29]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#3F6E4D]" />
        <span>
          Always confirm the exact amount and reference in your banking app before approving a KHQR screenshot.
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:max-w-md">
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="admin-input"
        >
          <option value="">All Methods</option>
          <option value="KHQR">KHQR</option>
          <option value="COD">COD</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="admin-input"
        >
          <option value="">All Statuses</option>
          <option value="submitted">Proof Submitted</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="paid">Paid</option>
          <option value="rejected">Rejected</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={5} />
        </div>
      ) : payments.length === 0 ? (
        <div className="admin-card p-10 text-center text-sm text-[#647268]">
          No payment records match your filter.
        </div>
      ) : (
        <>
          {/* Mobile Payment Cards */}
          <div className="space-y-3 md:hidden">
            {payments.map((p) => (
              <div key={p.id} className="admin-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-bold text-[#1F2922]">
                      #{p.order_number}
                    </p>
                    <p className="text-xs text-[#647268]">
                      {p.customer_name} • {p.customer_phone}
                    </p>
                  </div>
                  <p className="font-display text-base font-bold text-[#1F2922]">
                    {formatPrice(p.amount)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-[#F3F8F4] px-2.5 py-0.5 text-xs font-semibold text-[#1F2922]">
                    {p.payment_method}
                  </span>
                  <StatusBadge status={p.status} type="payment" />
                  <StatusBadge status={p.order_status} type="order" />
                </div>

                {p.transaction_reference && (
                  <p className="rounded-xl bg-[#F7FAF8] px-3 py-1.5 font-mono text-xs text-[#3F6E4D]">
                    Ref: {p.transaction_reference}
                  </p>
                )}
                {p.notes && <p className="text-xs text-[#647268]">Note: {p.notes}</p>}
                {p.rejection_reason && (
                  <p className="text-xs text-red-600">Reason: {p.rejection_reason}</p>
                )}

                <div className="flex flex-wrap gap-2 border-t border-[#E8EFE9] pt-3">
                  {p.proof_access_url && (
                    <button
                      type="button"
                      onClick={() => openProof(p)}
                      className="admin-btn-secondary min-h-[40px] flex-1 py-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" /> Receipt
                    </button>
                  )}

                  {p.payment_method === 'KHQR' && ['pending', 'submitted'].includes(p.status) && (
                    <>
                      <button
                        type="button"
                        disabled={updatingId === p.order_id}
                        onClick={() =>
                          handleReview(p.order_id, {
                            status: 'verified',
                            auto_confirm_order: p.order_status === 'pending',
                          })
                        }
                        className="admin-btn-primary min-h-[40px] flex-1 py-1.5 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === p.order_id}
                        onClick={() => setRejectTarget(p)}
                        className="tap-scale min-h-[40px] rounded-xl border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {p.payment_method === 'COD' && p.status === 'pending' && (
                    <button
                      type="button"
                      disabled={updatingId === p.order_id}
                      onClick={() => handleReview(p.order_id, { status: 'paid' })}
                      className="admin-btn-soft min-h-[40px] flex-1 py-1.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Mark Paid
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openManageModal(p)}
                    className="admin-btn-secondary min-h-[40px] px-3 py-1.5 text-xs"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Manage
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
                    <th className="px-5 py-3.5">Order</th>
                    <th className="px-4 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">Method & Ref</th>
                    <th className="px-4 py-3.5">Amount</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EFE9]">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F9FCFA]">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#1F2922]">#{p.order_number}</p>
                        <StatusBadge status={p.order_status} type="order" className="mt-1" />
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#1F2922]">{p.customer_name}</p>
                        <p className="text-xs text-[#647268]">{p.customer_phone}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#1F2922]">{p.payment_method}</p>
                        {p.transaction_reference && (
                          <p className="font-mono text-xs text-[#3F6E4D]">
                            {p.transaction_reference}
                          </p>
                        )}
                        {p.notes && (
                          <p className="mt-0.5 max-w-[190px] truncate text-[11px] text-[#647268]">
                            {p.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#1F2922]">
                        {formatPrice(p.amount)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={p.status} type="payment" />
                        {p.rejection_reason && (
                          <p className="mt-1 text-[11px] text-red-600">{p.rejection_reason}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {p.proof_access_url && (
                            <button
                              type="button"
                              onClick={() => openProof(p)}
                              className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" /> Receipt
                            </button>
                          )}

                          {p.payment_method === 'KHQR' &&
                            ['pending', 'submitted'].includes(p.status) && (
                              <>
                                <button
                                  type="button"
                                  disabled={updatingId === p.order_id}
                                  onClick={() =>
                                    handleReview(p.order_id, {
                                      status: 'verified',
                                      auto_confirm_order: p.order_status === 'pending',
                                    })
                                  }
                                  className="admin-btn-primary min-h-[36px] px-3 py-1.5 text-xs"
                                >
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingId === p.order_id}
                                  onClick={() => setRejectTarget(p)}
                                  className="tap-scale min-h-[36px] rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  Reject
                                </button>
                              </>
                            )}

                          {p.payment_method === 'COD' && p.status === 'pending' && (
                            <button
                              type="button"
                              disabled={updatingId === p.order_id}
                              onClick={() => handleReview(p.order_id, { status: 'paid' })}
                              className="admin-btn-soft min-h-[36px] px-3 py-1.5 text-xs"
                            >
                              Mark Paid
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openManageModal(p)}
                            className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" /> Manage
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

      {/* Payment Receipt Preview Modal */}
      <Modal
        isOpen={Boolean(previewUrl)}
        onClose={() => setPreviewUrl(null)}
        title={previewTitle}
        maxWidth="max-w-xl"
      >
        {previewUrl && (
          <img
            src={previewUrl}
            alt="Customer payment receipt"
            className="mx-auto max-h-[65vh] rounded-2xl border border-[#E4ECE6] object-contain"
          />
        )}
      </Modal>

      {/* Quick Reject Modal */}
      <Modal
        isOpen={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject Payment — #${rejectTarget?.order_number || ''}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#647268]">
            Enter a short note explaining why the payment could not be verified.
          </p>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Amount did not match or screenshot was unclear."
            className="admin-input"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                handleReview(rejectTarget.order_id, {
                  status: 'rejected',
                  rejection_reason: rejectReason,
                })
              }
              className="tap-scale min-h-[42px] rounded-xl bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Confirm Rejection
            </button>
          </div>
        </div>
      </Modal>

      {/* Full Admin Payment Control Modal */}
      <Modal
        isOpen={Boolean(manageTarget)}
        onClose={() => setManageTarget(null)}
        title={`Manage Payment — #${manageTarget?.order_number || ''}`}
        maxWidth="max-w-md"
      >
        {manageTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleReview(manageTarget.order_id, {
                status: manageForm.status,
                transaction_reference: manageForm.transaction_reference,
                note: manageForm.note,
                rejection_reason:
                  manageForm.status === 'rejected' ? manageForm.rejection_reason : undefined,
                auto_confirm_order: manageForm.auto_confirm_order,
              });
            }}
            className="space-y-4"
          >
            <div className="rounded-xl bg-[#F7FAF8] p-3 text-xs">
              <p className="font-semibold text-[#1F2922]">
                {manageTarget.customer_name} · {manageTarget.payment_method} ·{' '}
                <span className="text-[#3F6E4D]">{formatPrice(manageTarget.amount)}</span>
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Payment Status
              </label>
              <select
                value={manageForm.status}
                onChange={(e) => setManageForm({ ...manageForm, status: e.target.value })}
                className="admin-input"
              >
                <option value="pending">Pending</option>
                <option value="verified">Verified (KHQR Approved)</option>
                <option value="paid">Paid (Cash Collected)</option>
                <option value="rejected">Rejected</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Transaction Reference
              </label>
              <input
                type="text"
                value={manageForm.transaction_reference}
                onChange={(e) =>
                  setManageForm({ ...manageForm, transaction_reference: e.target.value })
                }
                placeholder="e.g. ABA-9837412"
                className="admin-input"
              />
            </div>

            {manageForm.status === 'rejected' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  Rejection Reason
                </label>
                <textarea
                  rows={2}
                  value={manageForm.rejection_reason}
                  onChange={(e) =>
                    setManageForm({ ...manageForm, rejection_reason: e.target.value })
                  }
                  placeholder="Why was this payment rejected?"
                  className="admin-input"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                Admin Payment Note
              </label>
              <textarea
                rows={2}
                value={manageForm.note}
                onChange={(e) => setManageForm({ ...manageForm, note: e.target.value })}
                placeholder="Optional internal verification note..."
                className="admin-input"
              />
            </div>

            {['verified', 'paid'].includes(manageForm.status) &&
              manageTarget.order_status === 'pending' && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE6DE] bg-[#F5FAF6] px-3 py-2.5 text-xs text-[#213D29]">
                  <input
                    type="checkbox"
                    checked={manageForm.auto_confirm_order}
                    onChange={(e) =>
                      setManageForm({ ...manageForm, auto_confirm_order: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#3F6E4D]"
                  />
                  <span>Also confirm this pending order automatically</span>
                </label>
              )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManageTarget(null)}
                className="admin-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingId === manageTarget.order_id}
                className="admin-btn-primary text-xs"
              >
                {updatingId === manageTarget.order_id ? 'Saving...' : 'Save Payment Update'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
