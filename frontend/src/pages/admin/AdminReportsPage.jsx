import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Send,
  Download,
  Trash2,
  Printer,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Calendar,
  RotateCcw,
} from 'lucide-react';
import { api, formatPrice, getApiError } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import Modal from '../../components/common/Modal';
import { TableSkeleton } from '../../components/common/Skeletons';

const PRESETS = [
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'last_3_months', label: 'Last 3 Months' },
  { key: 'last_6_months', label: 'Last 6 Months' },
  { key: 'this_year', label: 'This Year' },
  { key: 'custom', label: 'Custom Range' },
];

function getDefaultPreviousMonthKey() {
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
}

function TelegramDeliveryBadge({ status, error }) {
  if (status === 'sent') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#DCE8DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D3B26]">
        <CheckCircle2 className="h-3 w-3" /> Sent to Telegram
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span
        title={error || 'Delivery failed'}
        className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700"
      >
        <XCircle className="h-3 w-3" /> Telegram Failed
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
        <Clock className="h-3 w-3" /> Pending Delivery
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-[#647268]">
      Saved Only
    </span>
  );
}

export default function AdminReportsPage() {
  const { showToast } = useToast();

  // Report Filters
  const [preset, setPreset] = useState('this_month');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [resendingId, setResendingId] = useState(null);

  // Clear History Modal State
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearMode, setClearMode] = useState('month'); // 'month' | 'custom'
  const [clearMonth, setClearMonth] = useState(getDefaultPreviousMonthKey);
  const [clearStart, setClearStart] = useState('');
  const [clearEnd, setClearEnd] = useState('');
  const [clearOrders, setClearOrders] = useState(false);
  const [includeActivePayments, setIncludeActivePayments] = useState(false);
  const [includeCurrentMonth, setIncludeCurrentMonth] = useState(false);
  const [confirmPendingReports, setConfirmPendingReports] = useState(false);
  const [clearPreview, setClearPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [lastGeneratedReport, setLastGeneratedReport] = useState(null);

  const loadAll = async (overridePreset = preset, sDate = startDate, eDate = endDate) => {
    if (overridePreset === 'custom' && (!sDate || !eDate)) return;
    setLoading(true);
    try {
      const params =
        overridePreset === 'custom'
          ? { preset: 'custom', startDate: sDate, endDate: eDate }
          : { preset: overridePreset };

      const [sumRes, histRes] = await Promise.all([
        api.get('/admin/reports/summary', { params }),
        api.get('/admin/reports/history'),
      ]);
      setData(sumRes.data);
      setHistory(histRes.data.reports || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load payment reports.'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (preset !== 'custom') {
      loadAll(preset, startDate, endDate);
    }
  }, [preset]);

  // Live Dry-Run Preview whenever Clear History modal options change
  useEffect(() => {
    if (!clearModalOpen) return;
    const payload =
      clearMode === 'month'
        ? { month: clearMonth, includeActivePayments, includeCurrentMonth, clearOrders }
        : {
            startDate: clearStart,
            endDate: clearEnd,
            includeActivePayments,
            includeCurrentMonth,
            clearOrders,
          };

    if (clearMode === 'month' && !/^\d{4}-\d{2}$/.test(clearMonth)) return;
    if (clearMode === 'custom' && (!clearStart || !clearEnd)) {
      setClearPreview(null);
      return;
    }

    setPreviewLoading(true);
    api
      .post('/admin/reports/clear-history/preview', payload)
      .then(({ data: p }) => setClearPreview(p))
      .catch(() => setClearPreview(null))
      .finally(() => setPreviewLoading(false));
  }, [
    clearModalOpen,
    clearMode,
    clearMonth,
    clearStart,
    clearEnd,
    clearOrders,
    includeActivePayments,
    includeCurrentMonth,
  ]);

  const handleGenerateExcel = async (sendToTelegram = true) => {
    if (preset === 'custom' && (!startDate || !endDate || startDate > endDate)) {
      showToast('Please select a valid Start Date and End Date.', 'error');
      return;
    }

    setGenerating(true);
    try {
      const body = {
        preset,
        ...(preset === 'custom' ? { startDate, endDate } : {}),
        sendToTelegram,
      };
      const { data: res } = await api.post('/admin/reports/excel', body);

      if (sendToTelegram && res.telegram?.sent) {
        showToast(`Excel report "${res.report.filename}" generated and sent to Telegram!`);
      } else if (sendToTelegram && !res.telegram?.sent) {
        showToast(
          `Excel report saved, but Telegram delivery failed: ${res.telegram?.error || 'Check Telegram config'}`,
          'error',
          5000
        );
      } else {
        showToast(`Excel report "${res.report.filename}" saved to report history.`);
      }

      setLastGeneratedReport({
        filename: res.report?.filename,
        period_label: res.report?.period_label,
        start_date: res.report?.period_start
          ? new Date(res.report.period_start).toISOString().slice(0, 10)
          : data?.period?.start_date,
        end_date: res.report?.period_end
          ? new Date(res.report.period_end).toISOString().slice(0, 10)
          : data?.period?.end_date,
        telegram_sent: Boolean(res.telegram?.sent),
      });

      await loadAll();

      // Trigger browser download immediately for the newly generated .xlsx report
      if (res.report?.id) {
        await handleDownloadReport(res.report);
      }
    } catch (err) {
      showToast(getApiError(err, 'Failed to generate Excel report.'), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadReport = async (report) => {
    try {
      const res = await api.get(`/admin/reports/history/${report.id}/download`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = report.filename || 'Payment_Report.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(getApiError(err, 'Could not download Excel file.'), 'error');
    }
  };

  const handleResendTelegram = async (report) => {
    setResendingId(report.id);
    try {
      const { data: res } = await api.post(`/admin/reports/history/${report.id}/resend-telegram`);
      if (res.sent) {
        showToast(`Sent "${report.filename}" to Telegram group.`);
      } else {
        showToast(res.error || 'Telegram resend failed.', 'error');
      }
      await loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Could not resend report to Telegram.'), 'error');
    } finally {
      setResendingId(null);
    }
  };

  const openClearModal = (presetFromReport = null) => {
    const prevMonths = (data?.available_months || []).filter((m) => !m.is_current_month);
    if (presetFromReport?.start_date && presetFromReport?.end_date) {
      setClearMode('custom');
      setClearStart(presetFromReport.start_date);
      setClearEnd(presetFromReport.end_date);
      setClearOrders(true);
      setIncludeCurrentMonth(true);
    } else {
      setClearMode('month');
      setClearMonth(prevMonths[0]?.month_key || getDefaultPreviousMonthKey());
      setClearOrders(false);
      setIncludeCurrentMonth(false);
    }
    setIncludeActivePayments(false);
    setConfirmPendingReports(false);
    setClearPreview(null);
    setClearModalOpen(true);
  };

  const handleConfirmClearHistory = async () => {
    if (clearPreview?.blocked_by_current_month) {
      showToast('Check "Allow clearing current active month" to clear the current month.', 'error');
      return;
    }
    if (clearPreview?.pending_telegram_reports > 0 && !confirmPendingReports) {
      showToast('Please confirm clearing pending Telegram reports first.', 'error');
      return;
    }

    setClearing(true);
    try {
      const payload = {
        ...(clearMode === 'month'
          ? { month: clearMonth }
          : { startDate: clearStart, endDate: clearEnd }),
        includeActivePayments,
        includeCurrentMonth,
        confirmPendingReports,
        clearOrders,
      };
      const { data: res } = await api.post('/admin/reports/clear-history', payload);
      showToast(
        clearOrders
          ? `Cleared ${res.cleared_orders_count || 0} order(s), ${res.cleared_payments_count} payment(s) & ${res.cleared_reports_count} report(s) for ${res.period_label}. Products & customers kept safe!`
          : `Cleared ${res.cleared_payments_count} payment(s) & ${res.cleared_reports_count} report(s) for ${res.period_label}. Payment cycle reset!`
      );
      setClearModalOpen(false);
      setLastGeneratedReport(null);
      await loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Could not clear history.'), 'error');
    } finally {
      setClearing(false);
    }
  };

  const paymentSummary = data?.payment_summary || {
    record_count: 0,
    collected_count: 0,
    total_collected: 0,
    total_pending: 0,
    grand_total: 0,
  };

  const chartDays = useMemo(() => {
    return [...(data?.daily_sales || [])].slice(0, 10).reverse();
  }, [data]);
  const maxDailyRev = Math.max(...chartDays.map((d) => Number(d.revenue || 0)), 1);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & Primary Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            Payment Reports & Excel Export
          </h1>
          <p className="text-xs text-[#647268] sm:text-sm">
            Filter payments by period, export styled Excel (.xlsx) reports to Telegram, and manage payment cycles.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generating || loading}
            onClick={() => handleGenerateExcel(true)}
            className="admin-btn-primary min-h-[42px] flex-1 px-4 text-xs sm:flex-initial sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            {generating ? 'Generating & Sending...' : 'Export Excel & Send to Telegram'}
          </button>

          <button
            type="button"
            onClick={() => openClearModal()}
            className="tap-scale inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 sm:text-sm"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            Clear History
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="admin-btn-secondary min-h-[42px] px-3 py-2 text-xs"
          >
            <Printer className="h-4 w-4" />
            <span className="hidden sm:inline">PDF</span>
          </button>
        </div>
      </div>

      {/* Post-Report Quick Clear History Banner */}
      {lastGeneratedReport && (
        <div className="no-print flex flex-col gap-3 rounded-2xl border border-[#BBD5C0] bg-[#EEF7F0] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-[#1D3B26]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3F6E4D]" />
            <div>
              <p className="font-bold">
                Report Saved{lastGeneratedReport.telegram_sent ? ' & Sent to Telegram' : ''}:{' '}
                {lastGeneratedReport.filename}
              </p>
              <p className="mt-0.5 text-[#3F6E4D]">
                Your backup Excel report for {lastGeneratedReport.period_label} is ready. You can now safely clear payment &amp; order history for this period (products, customers &amp; settings stay untouched).
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => openClearModal(lastGeneratedReport)}
              className="tap-scale inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Reported History
            </button>
            <button
              type="button"
              onClick={() => setLastGeneratedReport(null)}
              className="admin-btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
            >
              Keep
            </button>
          </div>
        </div>
      )}

      {/* Report Period Filter Bar */}
      <section className="no-print admin-card space-y-3 p-3.5 sm:p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#1F2922]">
            <Calendar className="h-3.5 w-3.5 text-[#3F6E4D]" />
            Filter Report Period
          </span>
          {data?.period && (
            <span className="text-[11px] font-medium text-[#647268]">
              {data.period.start_date} to {data.period.end_date}
            </span>
          )}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
          {PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#3F6E4D] text-white'
                    : 'border border-[#DCE6DE] bg-white text-[#647268] hover:bg-[#F3F8F4] hover:text-[#1F2922]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {preset === 'custom' && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-[#E8EFE9] pt-3 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="admin-input"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-[#1F2922]">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="admin-input"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="button"
                onClick={() => loadAll('custom', startDate, endDate)}
                className="admin-btn-soft w-full text-xs"
              >
                Apply Date Range
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 2-Column Mobile KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="admin-card p-4">
          <p className="text-xs text-[#647268]">Total Collected</p>
          <p className="mt-1 font-display text-xl font-bold text-[#3F6E4D] sm:text-2xl">
            {formatPrice(paymentSummary.total_collected)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">
            {paymentSummary.collected_count} verified/paid
          </p>
        </div>

        <div className="admin-card p-4">
          <p className="text-xs text-[#647268]">Pending Payments</p>
          <p className="mt-1 font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            {formatPrice(paymentSummary.total_pending)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">Awaiting confirmation</p>
        </div>

        <div className="admin-card p-4">
          <p className="text-xs text-[#647268]">Payment Records</p>
          <p className="mt-1 font-display text-xl font-bold text-[#1F2922] sm:text-2xl">
            {paymentSummary.record_count}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">
            Total {formatPrice(paymentSummary.grand_total)}
          </p>
        </div>

        <div className="admin-card p-4">
          <p className="text-xs text-[#647268]">Selected Period</p>
          <p className="mt-1 truncate font-display text-sm font-bold text-[#1F2922] sm:text-base">
            {data?.period?.label || '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#647268]">
            {history.length} saved Excel report{history.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="admin-card">
          <TableSkeleton rows={6} />
        </div>
      ) : (
        <>
          {/* Payment Records for Selected Period (Mobile Cards + Desktop Table) */}
          <section className="admin-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#1F2922]">
                  Payment Records — {data?.period?.label}
                </h2>
                <p className="text-xs text-[#647268]">
                  Member payments included in the Excel (.xlsx) export for this period
                </p>
              </div>
              <button
                type="button"
                disabled={generating}
                onClick={() => handleGenerateExcel(false)}
                className="no-print admin-btn-soft min-h-[36px] px-3 py-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Download .xlsx Only
              </button>
            </div>

            {(data?.payment_records || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-[#647268]">
                No payment records exist in this period yet. This period is ready for a fresh payment cycle.
              </div>
            ) : (
              <>
                {/* Mobile Payment Cards */}
                <div className="divide-y divide-[#E8EFE9] md:hidden">
                  {data.payment_records.map((rec) => (
                    <div key={rec.id} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#1F2922]">
                            {rec.member_name}
                          </p>
                          <p className="text-[11px] text-[#647268]">
                            #{rec.order_number} • {rec.payment_period}
                          </p>
                        </div>
                        <p className="shrink-0 font-display text-sm font-bold text-[#3F6E4D]">
                          {formatPrice(rec.amount)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={rec.status} type="payment" />
                          <span className="rounded-full bg-[#F3F8F4] px-2 py-0.5 text-[11px] font-medium text-[#1F2922]">
                            {rec.payment_method}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#647268]">
                          {new Date(rec.payment_date).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F7FAF8] text-xs uppercase text-[#647268]">
                      <tr>
                        <th className="px-5 py-3">Member Name</th>
                        <th className="px-4 py-3">Order #</th>
                        <th className="px-4 py-3">Payment Date</th>
                        <th className="px-4 py-3">Month / Period</th>
                        <th className="px-4 py-3">Method</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8EFE9]">
                      {data.payment_records.map((rec) => (
                        <tr key={rec.id} className="hover:bg-[#F9FCFA]">
                          <td className="px-5 py-3">
                            <p className="font-semibold text-[#1F2922]">{rec.member_name}</p>
                            <p className="text-xs text-[#647268]">{rec.customer_phone}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[#1F2922]">
                            #{rec.order_number}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#647268]">
                            {new Date(rec.payment_date).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#1F2922]">{rec.payment_period}</td>
                          <td className="px-4 py-3 text-xs font-medium text-[#1F2922]">
                            {rec.payment_method}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={rec.status} type="payment" />
                          </td>
                          <td className="px-5 py-3 text-right font-bold text-[#1F2922]">
                            {formatPrice(rec.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Saved Excel Report History & Telegram Delivery Status */}
          <section className="no-print admin-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#1F2922]">
                  Generated Excel Reports History
                </h2>
                <p className="text-xs text-[#647268]">
                  Download previous .xlsx files or resend to your Telegram group
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadAll()}
                className="admin-btn-secondary min-h-[36px] px-3 py-1 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            {history.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#647268]">
                No Excel reports generated yet. Click <strong>Export Excel & Send to Telegram</strong> above to create your first report.
              </div>
            ) : (
              <>
                {/* Mobile History Cards */}
                <div className="divide-y divide-[#E8EFE9] md:hidden">
                  {history.map((rep) => (
                    <div key={rep.id} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#1F2922]">
                            {rep.filename}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#647268]">
                            {rep.period_label} • {rep.record_count} records
                          </p>
                        </div>
                        <p className="shrink-0 font-display text-sm font-bold text-[#3F6E4D]">
                          {formatPrice(rep.total_collected)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <TelegramDeliveryBadge
                          status={rep.telegram_status}
                          error={rep.telegram_error}
                        />
                        <span className="text-[11px] text-[#647268]">
                          {new Date(rep.created_at).toLocaleString()}
                        </span>
                      </div>

                      {rep.telegram_error && rep.telegram_status === 'failed' && (
                        <p className="text-[11px] text-red-600">{rep.telegram_error}</p>
                      )}

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleDownloadReport(rep)}
                          className="admin-btn-soft min-h-[38px] py-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download .xlsx
                        </button>
                        <button
                          type="button"
                          disabled={resendingId === rep.id}
                          onClick={() => handleResendTelegram(rep)}
                          className="admin-btn-secondary min-h-[38px] py-1.5 text-xs"
                        >
                          <Send className="h-3.5 w-3.5 text-[#3F6E4D]" />
                          {resendingId === rep.id ? 'Sending...' : 'Send Telegram'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F7FAF8] text-xs uppercase text-[#647268]">
                      <tr>
                        <th className="px-5 py-3">Excel File</th>
                        <th className="px-4 py-3">Period</th>
                        <th className="px-4 py-3">Collected</th>
                        <th className="px-4 py-3">Telegram Status</th>
                        <th className="px-4 py-3">Created</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8EFE9]">
                      {history.map((rep) => (
                        <tr key={rep.id} className="hover:bg-[#F9FCFA]">
                          <td className="px-5 py-3">
                            <p className="font-semibold text-[#1F2922]">{rep.filename}</p>
                            <p className="text-xs text-[#647268]">
                              {rep.record_count} records • by {rep.created_by_name || 'Admin'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#1F2922]">{rep.period_label}</td>
                          <td className="px-4 py-3 font-semibold text-[#3F6E4D]">
                            {formatPrice(rep.total_collected)}
                          </td>
                          <td className="px-4 py-3">
                            <TelegramDeliveryBadge
                              status={rep.telegram_status}
                              error={rep.telegram_error}
                            />
                            {rep.telegram_error && rep.telegram_status === 'failed' && (
                              <p className="mt-1 max-w-[200px] truncate text-[11px] text-red-600">
                                {rep.telegram_error}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#647268]">
                            {new Date(rep.created_at).toLocaleString()}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleDownloadReport(rep)}
                                className="admin-btn-soft min-h-[36px] px-3 py-1.5 text-xs"
                              >
                                <Download className="h-3.5 w-3.5" /> .xlsx
                              </button>
                              <button
                                type="button"
                                disabled={resendingId === rep.id}
                                onClick={() => handleResendTelegram(rep)}
                                className="admin-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                              >
                                <Send className="h-3.5 w-3.5 text-[#3F6E4D]" />
                                {resendingId === rep.id ? 'Sending...' : 'Telegram'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Daily Revenue Chart & Product Sales Ranking */}
          {chartDays.length > 0 && (
            <section className="admin-card p-4 sm:p-5">
              <h2 className="font-display text-base font-bold text-[#1F2922]">
                Daily Revenue ({data?.period?.label})
              </h2>
              <div className="mt-4 flex h-40 items-end gap-2">
                {chartDays.map((d) => {
                  const pct = Math.max(8, Math.round((Number(d.revenue) / maxDailyRev) * 100));
                  return (
                    <div
                      key={d.date}
                      className="flex h-full flex-1 flex-col items-center justify-end"
                    >
                      <span className="mb-1 text-[10px] font-semibold text-[#3F6E4D]">
                        ${Math.round(d.revenue)}
                      </span>
                      <div className="flex w-full flex-1 items-end justify-center">
                        <div
                          style={{ height: `${pct}%` }}
                          className="w-full max-w-[38px] rounded-t-lg bg-[#BCE0C4]"
                        />
                      </div>
                      <span className="mt-1.5 text-[10px] text-[#647268]">{d.date.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Product Sales Ranking */}
            <section className="admin-card overflow-hidden">
              <div className="border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
                <h2 className="font-display text-base font-bold text-[#1F2922]">
                  Top Products in Period
                </h2>
              </div>
              {(data?.product_sales || []).length === 0 ? (
                <p className="p-6 text-center text-xs text-[#647268]">
                  No product sales in this period.
                </p>
              ) : (
                <div className="divide-y divide-[#E8EFE9]">
                  {data.product_sales.slice(0, 8).map((p, i) => (
                    <div
                      key={p.product_id || i}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs sm:px-5 sm:text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#1F2922]">{p.product_name}</p>
                        <p className="text-[11px] text-[#647268]">{p.units_sold} units sold</p>
                      </div>
                      <p className="shrink-0 font-bold text-[#1F2922]">{formatPrice(p.revenue)}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Cleared Payment Cycles Log */}
            <section className="admin-card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[#E8EFE9] px-4 py-3.5 sm:px-5">
                <RotateCcw className="h-4 w-4 text-[#3F6E4D]" />
                <h2 className="font-display text-base font-bold text-[#1F2922]">
                  Restarted Payment Cycles
                </h2>
              </div>
              {(data?.cycle_resets || []).length === 0 ? (
                <p className="p-6 text-center text-xs text-[#647268]">
                  No previous payment periods have been cleared yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E8EFE9]">
                  {data.cycle_resets.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 px-4 py-3 text-xs sm:px-5"
                    >
                      <div>
                        <p className="font-semibold text-[#1F2922]">{r.period_label}</p>
                        <p className="text-[11px] text-[#647268]">
                          Cleared {r.cleared_payments_count} payment(s), {r.cleared_reports_count}{' '}
                          report(s) • by {r.cleared_by_name || 'Admin'}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] text-[#647268]">
                        {new Date(r.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Clear Previous Payment, Order & Report History Confirmation Modal */}
      <Modal
        isOpen={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="Clear Payment & Order History"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Safe History Cleanup Only</p>
              <p className="mt-0.5 leading-relaxed">
                Clears ONLY historical records in the selected period.{' '}
                <strong>
                  Products, inventory, customer accounts, delivery zones, and shop settings are NEVER deleted.
                </strong>
              </p>
            </div>
          </div>

          {/* Scope Selector: Payment Cycle Only vs Payment & Order History */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setClearOrders(false)}
              className={`rounded-2xl border p-3 text-left text-xs transition-colors ${
                !clearOrders
                  ? 'border-[#3F6E4D] bg-[#EEF7F0] text-[#1D3B26]'
                  : 'border-[#DCE6DE] bg-white text-[#647268]'
              }`}
            >
              <p className="font-bold">Reset Payment Cycle Only</p>
              <p className="mt-0.5 text-[11px]">
                Clears payment records &amp; Excel logs; keeps orders in database.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setClearOrders(true)}
              className={`rounded-2xl border p-3 text-left text-xs transition-colors ${
                clearOrders
                  ? 'border-red-400 bg-red-50 text-red-900'
                  : 'border-[#DCE6DE] bg-white text-[#647268]'
              }`}
            >
              <p className="font-bold">Clear Payments &amp; Orders</p>
              <p className="mt-0.5 text-[11px]">
                Clears both order history &amp; payment history after exporting report.
              </p>
            </button>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setClearMode('month')}
              className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                clearMode === 'month'
                  ? 'bg-[#3F6E4D] text-white'
                  : 'border border-[#DCE6DE] bg-white text-[#647268]'
              }`}
            >
              Select Month
            </button>
            <button
              type="button"
              onClick={() => setClearMode('custom')}
              className={`min-h-[40px] rounded-xl text-xs font-semibold ${
                clearMode === 'custom'
                  ? 'bg-[#3F6E4D] text-white'
                  : 'border border-[#DCE6DE] bg-white text-[#647268]'
              }`}
            >
              Custom Period
            </button>
          </div>

          {clearMode === 'month' ? (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#1F2922]">
                Choose Previous Month (YYYY-MM)
              </label>
              <input
                type="month"
                value={clearMonth}
                onChange={(e) => setClearMonth(e.target.value)}
                className="admin-input"
              />
              {(data?.available_months || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {data.available_months.map((m) => (
                    <button
                      key={m.month_key}
                      type="button"
                      onClick={() => setClearMonth(m.month_key)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        clearMonth === m.month_key
                          ? 'border-[#3F6E4D] bg-[#E5F0E7] text-[#1D3B26]'
                          : 'border-[#DCE6DE] bg-white text-[#647268]'
                      }`}
                    >
                      {m.label} ({m.payments_count}){m.is_current_month ? ' • Active' : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  Start Date
                </label>
                <input
                  type="date"
                  value={clearStart}
                  onChange={(e) => setClearStart(e.target.value)}
                  className="admin-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1F2922]">
                  End Date
                </label>
                <input
                  type="date"
                  value={clearEnd}
                  onChange={(e) => setClearEnd(e.target.value)}
                  className="admin-input"
                />
              </div>
            </div>
          )}

          {/* Safeguard Checkboxes */}
          <div className="space-y-2.5 rounded-2xl border border-[#E4ECE6] bg-[#F7FAF8] p-3.5 text-xs text-[#1F2922]">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={includeActivePayments}
                onChange={(e) => setIncludeActivePayments(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded"
              />
              <span>
                Also clear active <strong>pending / submitted</strong> payments in this period
                (unchecked keeps active unpaid records safe)
              </span>
            </label>

            {clearPreview?.overlaps_current_month && (
              <label className="flex cursor-pointer items-start gap-2 text-amber-900">
                <input
                  type="checkbox"
                  checked={includeCurrentMonth}
                  onChange={(e) => setIncludeCurrentMonth(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>
                  <strong>Current Month Protection:</strong> Explicitly allow clearing records from
                  the current active month
                </span>
              </label>
            )}
          </div>

          {/* Live Dry-Run Preview Summary */}
          {previewLoading ? (
            <p className="text-center text-xs text-[#647268]">Calculating records in period...</p>
          ) : clearPreview ? (
            <div className="space-y-2 rounded-2xl border border-[#DCE6DE] bg-white p-3.5 text-xs">
              <p className="font-semibold text-[#1F2922]">
                Preview for {clearPreview.period.label}:
              </p>
              <div className={`grid gap-2 ${clearOrders ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div className="rounded-xl bg-[#F7FAF8] p-2.5">
                  <span className="text-[#647268]">Payments</span>
                  <p className="mt-0.5 text-sm font-bold text-[#1F2922]">
                    {clearPreview.payments_to_clear} ({formatPrice(clearPreview.amount_to_clear)})
                  </p>
                </div>
                {clearOrders && (
                  <div className="rounded-xl bg-red-50 p-2.5">
                    <span className="text-red-700">Orders</span>
                    <p className="mt-0.5 text-sm font-bold text-red-900">
                      {clearPreview.orders_to_clear || 0}
                    </p>
                  </div>
                )}
                <div className="rounded-xl bg-[#F7FAF8] p-2.5">
                  <span className="text-[#647268]">Excel Reports</span>
                  <p className="mt-0.5 text-sm font-bold text-[#1F2922]">
                    {clearPreview.reports_to_clear}
                  </p>
                </div>
              </div>

              {clearPreview.active_payments_skipped > 0 && (
                <p className="text-[11px] text-[#3F6E4D]">
                  Protected: {clearPreview.active_payments_skipped} active pending/submitted
                  payment(s) will NOT be cleared.
                </p>
              )}

              {clearPreview.pending_telegram_reports > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
                  <p className="font-semibold">
                    Warning: {clearPreview.pending_telegram_reports} Telegram report(s) are still
                    pending delivery!
                  </p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={confirmPendingReports}
                      onChange={(e) => setConfirmPendingReports(e.target.checked)}
                      className="h-4 w-4 rounded"
                    />
                    <span>I understand and still want to clear pending Telegram reports</span>
                  </label>
                </div>
              )}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setClearModalOpen(false)}
              className="admin-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                clearing ||
                !clearPreview ||
                clearPreview.blocked_by_current_month ||
                (clearPreview.pending_telegram_reports > 0 && !confirmPendingReports)
              }
              onClick={handleConfirmClearHistory}
              className="tap-scale inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              {clearing ? 'Clearing & Resetting Cycle...' : 'Confirm Clear & Restart Cycle'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
