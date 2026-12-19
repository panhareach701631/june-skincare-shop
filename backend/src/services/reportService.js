const ExcelJS = require('exceljs');
const config = require('../config/env');
const { query, withTransaction } = require('../config/db');
const storageService = require('./storageService');
const telegramClient = require('./telegramClient');
const realtimeService = require('./realtimeService');
const { createAppError } = require('./orderService');
const { formatCurrency, escapeHtml } = require('../utils/formatters');
const { PAYMENT_STATUS_LABELS } = require('../utils/statusMachine');
const { isUuid } = require('../utils/validators');

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatMonthYear(date) {
  const d = new Date(date);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function toIsoDateOnly(date) {
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * Resolve report period filters:
 * this_month | last_month | last_3_months | last_6_months | this_year | custom
 */
function resolvePeriodRange({ preset = 'this_month', startDate = '', endDate = '', month = '' } = {}) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const monthIdx = now.getUTCMonth();

  // Direct YYYY-MM month selector (used by Clear History or monthly export)
  if (month && /^\d{4}-\d{2}$/.test(String(month).trim())) {
    const [y, m] = String(month).trim().split('-').map(Number);
    if (m < 1 || m > 12) throw createAppError(400, 'Invalid month format. Expected YYYY-MM.');
    const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    const label = `${MONTH_NAMES[m - 1]} ${y}`;
    return {
      preset: 'month',
      periodKey: `${y}-${String(m).padStart(2, '0')}`,
      label,
      filename: `Payment_Report_${MONTH_NAMES[m - 1]}_${y}.xlsx`,
      start,
      end,
      startDate: toIsoDateOnly(start),
      endDate: toIsoDateOnly(end),
    };
  }

  const normalized = String(preset || 'this_month').trim().toLowerCase();

  if (normalized === 'custom') {
    if (!startDate || !endDate) {
      throw createAppError(400, 'Please provide both Start Date and End Date for a custom range.');
    }
    const start = new Date(`${String(startDate).trim()}T00:00:00.000Z`);
    const end = new Date(`${String(endDate).trim()}T23:59:59.999Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw createAppError(400, 'Invalid custom date format. Use YYYY-MM-DD.');
    }
    if (start > end) {
      throw createAppError(400, 'Start Date must be on or before End Date.');
    }
    const sStr = toIsoDateOnly(start);
    const eStr = toIsoDateOnly(end);
    return {
      preset: 'custom',
      periodKey: `custom:${sStr}_${eStr}`,
      label: `${sStr} to ${eStr}`,
      filename: `Payment_Report_${sStr}_to_${eStr}.xlsx`,
      start,
      end,
      startDate: sStr,
      endDate: eStr,
    };
  }

  let start;
  let end;
  let label;
  let filename;
  let periodKey;

  switch (normalized) {
    case 'last_month': {
      start = new Date(Date.UTC(year, monthIdx - 1, 1, 0, 0, 0, 0));
      end = new Date(Date.UTC(year, monthIdx, 0, 23, 59, 59, 999));
      const mName = MONTH_NAMES[start.getUTCMonth()];
      const yNum = start.getUTCFullYear();
      label = `${mName} ${yNum}`;
      filename = `Payment_Report_${mName}_${yNum}.xlsx`;
      periodKey = `${yNum}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
      break;
    }
    case 'last_3_months': {
      start = new Date(Date.UTC(year, monthIdx - 2, 1, 0, 0, 0, 0));
      end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
      label = `Last 3 Months (${formatMonthYear(start)} - ${formatMonthYear(end)})`;
      filename = `Payment_Report_Last_3_Months_${year}.xlsx`;
      periodKey = `last_3_months:${toIsoDateOnly(start)}_${toIsoDateOnly(end)}`;
      break;
    }
    case 'last_6_months': {
      start = new Date(Date.UTC(year, monthIdx - 5, 1, 0, 0, 0, 0));
      end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
      label = `Last 6 Months (${formatMonthYear(start)} - ${formatMonthYear(end)})`;
      filename = `Payment_Report_Last_6_Months_${year}.xlsx`;
      periodKey = `last_6_months:${toIsoDateOnly(start)}_${toIsoDateOnly(end)}`;
      break;
    }
    case 'this_year': {
      start = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
      end = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
      label = `Year ${year}`;
      filename = `Payment_Report_Year_${year}.xlsx`;
      periodKey = `year:${year}`;
      break;
    }
    case 'this_month':
    default: {
      start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
      end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
      const mName = MONTH_NAMES[monthIdx];
      label = `${mName} ${year}`;
      filename = `Payment_Report_${mName}_${year}.xlsx`;
      periodKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
      break;
    }
  }

  return {
    preset: normalized === 'this_month' || ['last_month', 'last_3_months', 'last_6_months', 'this_year'].includes(normalized)
      ? normalized
      : 'this_month',
    periodKey,
    label,
    filename,
    start,
    end,
    startDate: toIsoDateOnly(start),
    endDate: toIsoDateOnly(end),
  };
}

function getCurrentMonthBounds() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  return {
    start: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999)),
    key: `${y}-${String(m + 1).padStart(2, '0')}`,
    label: `${MONTH_NAMES[m]} ${y}`,
  };
}

/**
 * Fetch filtered payment records, collected totals, sales breakdown, available past months, and cycle resets.
 */
async function getFilteredReportSummary({ preset = 'this_month', startDate = '', endDate = '', month = '' } = {}) {
  const period = resolvePeriodRange({ preset, startDate, endDate, month });

  const [
    paymentsRes,
    dailyRes,
    monthlyRes,
    productRes,
    monthsAvailRes,
    resetsRes,
  ] = await Promise.all([
    query(
      `SELECT p.id, p.order_id, p.payment_method, p.amount, p.status,
              p.transaction_reference, p.verified_at, p.created_at,
              o.order_number, o.customer_name AS member_name, o.customer_phone, o.order_status
       FROM payments p
       INNER JOIN orders o ON o.id = p.order_id
       WHERE p.created_at >= $1::timestamptz AND p.created_at <= $2::timestamptz
       ORDER BY p.created_at DESC`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT TO_CHAR(date_trunc('day', created_at), 'YYYY-MM-DD') AS date,
              COUNT(*)::int AS orders_count,
              COALESCE(SUM(subtotal), 0) AS subtotal,
              COALESCE(SUM(delivery_fee), 0) AS delivery_fees,
              COALESCE(SUM(total), 0) AS revenue
       FROM orders
       WHERE order_status NOT IN ('cancelled', 'rejected')
         AND created_at >= $1::timestamptz AND created_at <= $2::timestamptz
       GROUP BY 1
       ORDER BY 1 DESC`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT TO_CHAR(date_trunc('month', created_at), 'YYYY-MM') AS month,
              COUNT(*)::int AS orders_count,
              COALESCE(SUM(total), 0) AS revenue,
              COALESCE(SUM(discount), 0) AS total_discounts
       FROM orders
       WHERE order_status NOT IN ('cancelled', 'rejected')
       GROUP BY 1
       ORDER BY 1 DESC
       LIMIT 12`
    ),
    query(
      `SELECT oi.product_id, oi.product_name,
              SUM(oi.quantity)::int AS units_sold,
              COALESCE(SUM(oi.line_total), 0) AS revenue
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status NOT IN ('cancelled', 'rejected')
         AND o.created_at >= $1::timestamptz AND o.created_at <= $2::timestamptz
       GROUP BY oi.product_id, oi.product_name
       ORDER BY revenue DESC
       LIMIT 25`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT TO_CHAR(date_trunc('month', created_at), 'YYYY-MM') AS month_key,
              COUNT(*)::int AS payments_count,
              COALESCE(SUM(amount) FILTER (WHERE status IN ('verified', 'paid')), 0) AS collected_amount,
              COALESCE(SUM(amount), 0) AS total_amount
       FROM payments
       GROUP BY 1
       ORDER BY 1 DESC`
    ),
    query(
      `SELECT * FROM payment_cycle_resets ORDER BY created_at DESC LIMIT 20`
    ),
  ]);

  let totalCollected = 0;
  let totalPending = 0;
  let totalRejected = 0;
  let collectedCount = 0;

  const paymentRecords = paymentsRes.rows.map((row) => {
    const amount = Number(row.amount || 0);
    if (['verified', 'paid'].includes(row.status)) {
      totalCollected += amount;
      collectedCount += 1;
    } else if (['pending', 'submitted'].includes(row.status)) {
      totalPending += amount;
    } else {
      totalRejected += amount;
    }

    const paymentDate = row.verified_at || row.created_at;
    return {
      id: row.id,
      order_id: row.order_id,
      order_number: row.order_number,
      member_name: row.member_name,
      customer_phone: row.customer_phone,
      payment_date: paymentDate,
      created_at: row.created_at,
      payment_period: formatMonthYear(row.created_at),
      payment_method: row.payment_method,
      transaction_reference: row.transaction_reference || '',
      amount,
      status: row.status,
      status_label: PAYMENT_STATUS_LABELS[row.status] || row.status,
      order_status: row.order_status,
    };
  });

  const currentMonth = getCurrentMonthBounds();
  const availableMonths = monthsAvailRes.rows.map((m) => {
    const [y, mo] = m.month_key.split('-').map(Number);
    return {
      month_key: m.month_key,
      label: `${MONTH_NAMES[mo - 1]} ${y}`,
      payments_count: Number(m.payments_count),
      collected_amount: Number(m.collected_amount),
      total_amount: Number(m.total_amount),
      is_current_month: m.month_key === currentMonth.key,
    };
  });

  return {
    period: {
      preset: period.preset,
      period_key: period.periodKey,
      label: period.label,
      filename: period.filename,
      start_date: period.startDate,
      end_date: period.endDate,
    },
    payment_summary: {
      record_count: paymentRecords.length,
      collected_count: collectedCount,
      total_collected: Number(totalCollected.toFixed(2)),
      total_pending: Number(totalPending.toFixed(2)),
      total_rejected: Number(totalRejected.toFixed(2)),
      grand_total: Number((totalCollected + totalPending + totalRejected).toFixed(2)),
    },
    payment_records: paymentRecords,
    daily_sales: dailyRes.rows.map((r) => ({
      ...r,
      subtotal: Number(r.subtotal),
      delivery_fees: Number(r.delivery_fees),
      revenue: Number(r.revenue),
    })),
    monthly_sales: monthlyRes.rows.map((r) => ({
      ...r,
      revenue: Number(r.revenue),
      total_discounts: Number(r.total_discounts),
    })),
    product_sales: productRes.rows.map((r) => ({
      ...r,
      revenue: Number(r.revenue),
    })),
    available_months: availableMonths,
    cycle_resets: resetsRes.rows.map((r) => ({
      ...r,
      cleared_amount: Number(r.cleared_amount || 0),
    })),
  };
}

/**
 * Generate a professionally styled .xlsx Excel workbook buffer using ExcelJS.
 */
async function buildPaymentExcelBuffer(reportData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'June Skincare Shop';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Payment Report', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  // Column definitions & widths
  sheet.columns = [
    { key: 'no', width: 6 },
    { key: 'order_number', width: 15 },
    { key: 'member_name', width: 24 },
    { key: 'customer_phone', width: 16 },
    { key: 'payment_date', width: 20 },
    { key: 'payment_period', width: 18 },
    { key: 'payment_method', width: 12 },
    { key: 'transaction_reference', width: 20 },
    { key: 'status_label', width: 22 },
    { key: 'amount', width: 18 },
  ];

  // Title Banner (Row 1)
  sheet.mergeCells('A1:J1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'JUNE SKINCARE SHOP — PAYMENT REPORT';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF1D3B26' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE8DC' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 30;

  // Metadata Rows (Rows 2-4)
  sheet.mergeCells('A2:E2');
  sheet.getCell('A2').value = `Report Period: ${reportData.period.label}`;
  sheet.getCell('A2').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF333A34' } };

  sheet.mergeCells('F2:J2');
  sheet.getCell('F2').value = `Date Range: ${reportData.period.start_date} to ${reportData.period.end_date}`;
  sheet.getCell('F2').alignment = { horizontal: 'right' };
  sheet.getCell('F2').font = { name: 'Calibri', size: 10, color: { argb: 'FF647268' } };

  sheet.mergeCells('A3:E3');
  sheet.getCell('A3').value = `Generated On: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  sheet.getCell('A3').font = { name: 'Calibri', size: 10, color: { argb: 'FF647268' } };

  sheet.mergeCells('F3:J3');
  sheet.getCell('F3').value = `Total Collected (Verified/Paid): ${formatCurrency(reportData.payment_summary.total_collected)}`;
  sheet.getCell('F3').alignment = { horizontal: 'right' };
  sheet.getCell('F3').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF213D29' } };

  sheet.addRow([]); // Spacer Row 4
  sheet.addRow([]); // Spacer Row 5

  // Table Header Row (Row 6)
  const headerValues = [
    'No.',
    'Order #',
    'Member Name',
    'Phone',
    'Payment Date',
    'Month / Period',
    'Method',
    'Transaction Ref',
    'Payment Status',
    'Payment Amount (USD)',
  ];
  const headerRow = sheet.getRow(6);
  headerRow.values = headerValues;
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3F6E4D' } };
    cell.alignment = { vertical: 'middle', horizontal: cell.col === 10 ? 'right' : 'left' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF2E5439' } },
      bottom: { style: 'thin', color: { argb: 'FF2E5439' } },
    };
  });

  // Payment Rows
  if (reportData.payment_records.length === 0) {
    const emptyRow = sheet.addRow(['', 'No payment records found for this period.']);
    sheet.mergeCells(`B${emptyRow.number}:J${emptyRow.number}`);
    emptyRow.getCell(2).font = { italic: true, color: { argb: 'FF647268' } };
  } else {
    reportData.payment_records.forEach((rec, idx) => {
      const row = sheet.addRow({
        no: idx + 1,
        order_number: `#${rec.order_number}`,
        member_name: rec.member_name,
        customer_phone: rec.customer_phone,
        payment_date: new Date(rec.payment_date).toISOString().replace('T', ' ').slice(0, 16),
        payment_period: rec.payment_period,
        payment_method: rec.payment_method,
        transaction_reference: rec.transaction_reference || '-',
        status_label: rec.status_label,
        amount: Number(rec.amount),
      });
      row.height = 20;

      const isEven = idx % 2 === 1;
      row.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1F2922' } };
        if (isEven) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7FAF8' } };
        }
        cell.border = {
          bottom: { style: 'hair', color: { argb: 'FFDCE6DE' } },
        };
      });

      const amtCell = row.getCell('amount');
      amtCell.numFmt = '$#,##0.00';
      amtCell.alignment = { horizontal: 'right' };
    });
  }

  // Summary Totals Block
  sheet.addRow([]);

  const addTotalRow = (label, amount, highlight = false) => {
    const row = sheet.addRow({});
    sheet.mergeCells(`A${row.number}:I${row.number}`);
    const lblCell = row.getCell(1);
    lblCell.value = label;
    lblCell.alignment = { horizontal: 'right', vertical: 'middle' };
    lblCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: highlight ? 'FF1D3B26' : 'FF333A34' } };

    const valCell = row.getCell(10);
    valCell.value = Number(amount);
    valCell.numFmt = '$#,##0.00';
    valCell.alignment = { horizontal: 'right', vertical: 'middle' };
    valCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: highlight ? 'FF1D3B26' : 'FF333A34' } };

    row.height = 23;
    if (highlight) {
      for (let col = 1; col <= 10; col++) {
        row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE8DC' } };
        row.getCell(col).border = {
          top: { style: 'thin', color: { argb: 'FF3F6E4D' } },
          bottom: { style: 'double', color: { argb: 'FF3F6E4D' } },
        };
      }
    }
  };

  addTotalRow(
    `Total Collected (${reportData.payment_summary.collected_count} verified/paid records):`,
    reportData.payment_summary.total_collected,
    true
  );
  addTotalRow('Pending / Awaiting Verification:', reportData.payment_summary.total_pending, false);
  addTotalRow(
    `Grand Total (${reportData.payment_summary.record_count} total records):`,
    reportData.payment_summary.grand_total,
    false
  );

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function getAdminGroupId() {
  return process.env.TELEGRAM_ADMIN_GROUP_ID || config.telegram.adminGroupId || '';
}

function buildTelegramReportCaption(report) {
  return [
    `<b>PAYMENT REPORT — JUNE SKINCARE SHOP</b>`,
    ``,
    `<b>Period:</b> ${escapeHtml(report.period_label)}`,
    `<b>Date Range:</b> ${escapeHtml(toIsoDateOnly(report.period_start))} to ${escapeHtml(toIsoDateOnly(report.period_end))}`,
    `<b>Records Included:</b> ${report.record_count}`,
    `<b>Total Collected:</b> ${formatCurrency(report.total_collected)}`,
    Number(report.total_pending) > 0
      ? `<b>Pending Verification:</b> ${formatCurrency(report.total_pending)}`
      : null,
    `<b>Generated By:</b> ${escapeHtml(report.created_by_name || 'Administrator')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Send a saved .xlsx report record to the configured Admin Telegram Group.
 * Only marks telegram_status = 'sent' AFTER Telegram confirms delivery with a message_id.
 */
async function deliverReportToTelegram(reportRow, fileBuffer) {
  const adminGroupId = getAdminGroupId();
  if (!adminGroupId || !telegramClient.isConfigured()) {
    const updated = await query(
      `UPDATE payment_reports
       SET telegram_status = 'failed',
           telegram_error = 'Telegram bot token or admin group ID is not configured.',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [reportRow.id]
    );
    return { ok: false, report: updated.rows[0], error: 'Telegram is not configured.' };
  }

  try {
    const caption = buildTelegramReportCaption(reportRow);
    const result = await telegramClient.sendDocument(
      adminGroupId,
      fileBuffer,
      reportRow.filename,
      caption
    );

    if (!result || !result.message_id) {
      throw new Error('Telegram API did not confirm document delivery.');
    }

    const updated = await query(
      `UPDATE payment_reports
       SET telegram_status = 'sent',
           telegram_chat_id = $1,
           telegram_message_id = $2,
           telegram_error = NULL,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [Number(adminGroupId), Number(result.message_id), reportRow.id]
    );

    return { ok: true, report: updated.rows[0], messageId: result.message_id };
  } catch (err) {
    const updated = await query(
      `UPDATE payment_reports
       SET telegram_status = 'failed',
           telegram_chat_id = $1,
           telegram_error = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [Number(adminGroupId) || null, err.message || 'Telegram sendDocument failed', reportRow.id]
    );
    return { ok: false, report: updated.rows[0], error: err.message };
  }
}

/**
 * End-to-end: Generate .xlsx -> Persist file & DB report history -> Send to Telegram -> Audit log.
 */
async function generateAndSendPaymentReport({
  preset = 'this_month',
  startDate = '',
  endDate = '',
  month = '',
  sendToTelegram = true,
  admin,
  ipAddress = null,
}) {
  const reportData = await getFilteredReportSummary({ preset, startDate, endDate, month });
  const excelBuffer = await buildPaymentExcelBuffer(reportData);

  const savedFile = await storageService.uploadReportFile(excelBuffer, reportData.period.filename);
  const periodObj = resolvePeriodRange({ preset, startDate, endDate, month });

  const insertedRes = await query(
    `INSERT INTO payment_reports (
       filename, period_preset, period_label, period_start, period_end,
       record_count, total_collected, total_pending, file_storage_path,
       telegram_status, created_by, created_by_name
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      periodObj.filename,
      periodObj.preset,
      periodObj.label,
      periodObj.start.toISOString(),
      periodObj.end.toISOString(),
      reportData.payment_summary.record_count,
      reportData.payment_summary.total_collected,
      reportData.payment_summary.total_pending,
      savedFile.storagePath,
      sendToTelegram ? 'pending' : 'skipped',
      admin?.id || null,
      admin?.full_name || 'Administrator',
    ]
  );

  let reportRow = insertedRes.rows[0];
  let telegramResult = { ok: false, skipped: !sendToTelegram };

  if (sendToTelegram) {
    telegramResult = await deliverReportToTelegram(reportRow, excelBuffer);
    reportRow = telegramResult.report || reportRow;
  }

  await query(
    `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
     VALUES ('admin_web', $1, $2, 'payment_report_generated', 'payment_report', $3, $4, $5)`,
    [
      admin?.id || null,
      admin?.full_name || 'Administrator',
      reportRow.id,
      JSON.stringify({
        filename: reportRow.filename,
        period_label: reportRow.period_label,
        record_count: reportRow.record_count,
        total_collected: Number(reportRow.total_collected),
        telegram_status: reportRow.telegram_status,
      }),
      ipAddress,
    ]
  );

  return {
    report: normalizeReportRow(reportRow),
    telegram: {
      attempted: Boolean(sendToTelegram),
      sent: reportRow.telegram_status === 'sent',
      status: reportRow.telegram_status,
      error: reportRow.telegram_error || null,
    },
  };
}

function normalizeReportRow(r) {
  return {
    ...r,
    record_count: Number(r.record_count || 0),
    total_collected: Number(r.total_collected || 0),
    total_pending: Number(r.total_pending || 0),
  };
}

async function listReportHistory() {
  const resDb = await query(
    `SELECT * FROM payment_reports ORDER BY created_at DESC LIMIT 100`
  );
  return resDb.rows.map(normalizeReportRow);
}

async function getReportDownload(reportId) {
  if (!isUuid(reportId)) throw createAppError(400, 'Invalid report ID.');
  const resDb = await query(`SELECT * FROM payment_reports WHERE id = $1`, [reportId]);
  if (resDb.rows.length === 0) throw createAppError(404, 'Report not found.');
  const report = resDb.rows[0];
  const buffer = await storageService.readReportFile(report.file_storage_path);
  if (!buffer) throw createAppError(404, 'Saved Excel file could not be found in storage.');
  return { report: normalizeReportRow(report), buffer };
}

async function resendReportToTelegram(reportId, admin, ipAddress = null) {
  const { report, buffer } = await getReportDownload(reportId);
  const result = await deliverReportToTelegram(report, buffer);

  await query(
    `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
     VALUES ('admin_web', $1, $2, 'payment_report_resent_telegram', 'payment_report', $3, $4, $5)`,
    [
      admin?.id || null,
      admin?.full_name || 'Administrator',
      report.id,
      JSON.stringify({ filename: report.filename, telegram_status: result.report?.telegram_status }),
      ipAddress,
    ]
  );

  return {
    report: normalizeReportRow(result.report || report),
    sent: result.ok,
    error: result.error || null,
  };
}

/**
 * Dry-run preview of Clear Payment, Order & Report History for a selected period.
 */
async function previewClearHistory({
  month = '',
  startDate = '',
  endDate = '',
  includeActivePayments = false,
  includeCurrentMonth = false,
  clearOrders = false,
}) {
  const period = month
    ? resolvePeriodRange({ month })
    : resolvePeriodRange({ preset: 'custom', startDate, endDate });

  const currentMonth = getCurrentMonthBounds();
  const overlapsCurrentMonth =
    period.start <= currentMonth.end && period.end >= currentMonth.start;

  const statusFilter = includeActivePayments
    ? ''
    : `AND status NOT IN ('pending', 'submitted')`;

  const orderStatusFilter = includeActivePayments
    ? ''
    : `AND payment_status NOT IN ('pending', 'submitted')`;

  const [payStats, activePayStats, orderStats, reportStats, pendingReportStats] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0) AS total_amount
       FROM payments
       WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz ${statusFilter}`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT COUNT(*)::int AS cnt
       FROM payments
       WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz
         AND status IN ('pending', 'submitted')`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT COUNT(*)::int AS cnt
       FROM orders
       WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz ${orderStatusFilter}`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT COUNT(*)::int AS cnt
       FROM payment_reports
       WHERE period_start >= $1::timestamptz AND period_end <= $2::timestamptz`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
    query(
      `SELECT COUNT(*)::int AS cnt
       FROM payment_reports
       WHERE period_start >= $1::timestamptz AND period_end <= $2::timestamptz
         AND telegram_status = 'pending'`,
      [period.start.toISOString(), period.end.toISOString()]
    ),
  ]);

  return {
    period: {
      period_key: period.periodKey,
      label: period.label,
      start_date: period.startDate,
      end_date: period.endDate,
    },
    clear_orders: Boolean(clearOrders),
    overlaps_current_month: overlapsCurrentMonth,
    blocked_by_current_month: overlapsCurrentMonth && !includeCurrentMonth,
    payments_to_clear: Number(payStats.rows[0]?.cnt || 0),
    orders_to_clear: clearOrders ? Number(orderStats.rows[0]?.cnt || 0) : 0,
    amount_to_clear: Number(payStats.rows[0]?.total_amount || 0),
    active_payments_skipped: includeActivePayments ? 0 : Number(activePayStats.rows[0]?.cnt || 0),
    reports_to_clear: Number(reportStats.rows[0]?.cnt || 0),
    pending_telegram_reports: Number(pendingReportStats.rows[0]?.cnt || 0),
  };
}

/**
 * Transactionally clear ONLY the selected period's payment history, report history,
 * and (when clearOrders=true) order history for that period.
 * NEVER deletes customer/member accounts, admin users, products, inventory, categories, brands, delivery zones, or settings!
 */
async function clearPaymentHistory({
  month = '',
  startDate = '',
  endDate = '',
  includeActivePayments = false,
  includeCurrentMonth = false,
  confirmPendingReports = false,
  clearOrders = false,
  admin,
  ipAddress = null,
}) {
  const period = month
    ? resolvePeriodRange({ month })
    : resolvePeriodRange({ preset: 'custom', startDate, endDate });

  const currentMonth = getCurrentMonthBounds();
  const overlapsCurrentMonth =
    period.start <= currentMonth.end && period.end >= currentMonth.start;

  if (overlapsCurrentMonth && !includeCurrentMonth) {
    throw createAppError(
      400,
      `The selected period overlaps the current active month (${currentMonth.label}). Check "Allow clearing current month" explicitly if you intend to clear active month records.`
    );
  }

  let filesToDelete = [];

  const result = await withTransaction(async (tx) => {
    // 1. Guard pending Telegram reports unless explicitly confirmed
    const pendingReportsRes = await tx.query(
      `SELECT id FROM payment_reports
       WHERE period_start >= $1::timestamptz AND period_end <= $2::timestamptz
         AND telegram_status = 'pending'
       FOR UPDATE`,
      [period.start.toISOString(), period.end.toISOString()]
    );

    if (pendingReportsRes.rows.length > 0 && !confirmPendingReports) {
      throw createAppError(
        409,
        `${pendingReportsRes.rows.length} Telegram report(s) in this period are still pending delivery. Confirm that you want to clear pending Telegram reports to proceed.`,
        { pending_telegram_reports: pendingReportsRes.rows.length }
      );
    }

    // 2. Identify & lock ONLY payments within selected period
    const statusClause = includeActivePayments
      ? ''
      : `AND status NOT IN ('pending', 'submitted')`;

    const paymentsToClearRes = await tx.query(
      `SELECT id, order_id, amount
       FROM payments
       WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz ${statusClause}
       FOR UPDATE`,
      [period.start.toISOString(), period.end.toISOString()]
    );

    const paymentIds = paymentsToClearRes.rows.map((p) => p.id);
    const affectedOrderIds = paymentsToClearRes.rows.map((p) => p.order_id);
    const clearedAmount = paymentsToClearRes.rows.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    // Track customers whose order/spend stats need recalculation
    const affectedCustomerSet = new Set();

    if (affectedOrderIds.length > 0) {
      const custRes = await tx.query(
        `SELECT DISTINCT customer_id FROM orders WHERE id = ANY($1::uuid[]) AND customer_id IS NOT NULL`,
        [affectedOrderIds]
      );
      for (const r of custRes.rows) affectedCustomerSet.add(r.customer_id);
    }

    // 3. Delete ONLY the selected period's payments
    if (paymentIds.length > 0) {
      await tx.query(`DELETE FROM payments WHERE id = ANY($1::uuid[])`, [paymentIds]);
    }

    let clearedOrdersCount = 0;

    if (clearOrders) {
      // Clear ONLY historical orders in the selected period (cascades order_items, shipments, status history, telegram logs)
      const orderStatusClause = includeActivePayments
        ? ''
        : `AND payment_status NOT IN ('pending', 'submitted')`;

      const ordersToDeleteRes = await tx.query(
        `SELECT id, customer_id FROM orders
         WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz ${orderStatusClause}
         FOR UPDATE`,
        [period.start.toISOString(), period.end.toISOString()]
      );

      const orderIdsToDelete = ordersToDeleteRes.rows.map((o) => o.id);
      for (const o of ordersToDeleteRes.rows) {
        if (o.customer_id) affectedCustomerSet.add(o.customer_id);
      }

      if (orderIdsToDelete.length > 0) {
        await tx.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIdsToDelete]);
        clearedOrdersCount = orderIdsToDelete.length;
      }
    } else if (affectedOrderIds.length > 0) {
      // Payment-only reset: keep orders and reset payment_status to 'pending' for a fresh cycle
      await tx.query(
        `UPDATE orders
         SET payment_status = 'pending', updated_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [affectedOrderIds]
      );
    }

    // Recalculate total_orders and total_spent ONLY for affected customers from remaining records
    const affectedCustomerIds = Array.from(affectedCustomerSet);
    if (affectedCustomerIds.length > 0) {
      await tx.query(
        `UPDATE customers c
         SET total_orders = COALESCE((
               SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id
             ), 0),
             total_spent = COALESCE((
               SELECT SUM(p.amount)
               FROM payments p
               INNER JOIN orders o ON o.id = p.order_id
               WHERE o.customer_id = c.id
                 AND o.order_status NOT IN ('cancelled', 'rejected')
             ), 0),
             updated_at = NOW()
         WHERE c.id = ANY($1::uuid[])`,
        [affectedCustomerIds]
      );
    }

    // 4. Delete ONLY matching payment_reports for the selected period
    const reportsToDeleteRes = await tx.query(
      `SELECT id, file_storage_path
       FROM payment_reports
       WHERE period_start >= $1::timestamptz AND period_end <= $2::timestamptz
       FOR UPDATE`,
      [period.start.toISOString(), period.end.toISOString()]
    );
    filesToDelete = reportsToDeleteRes.rows.map((r) => r.file_storage_path).filter(Boolean);
    const reportIds = reportsToDeleteRes.rows.map((r) => r.id);

    if (reportIds.length > 0) {
      await tx.query(`DELETE FROM payment_reports WHERE id = ANY($1::uuid[])`, [reportIds]);
    }

    // 5. Log fresh payment cycle reset
    const resetRes = await tx.query(
      `INSERT INTO payment_cycle_resets (
         period_key, period_label, period_start, period_end,
         cleared_payments_count, cleared_reports_count, cleared_amount,
         included_active_records, cleared_by, cleared_by_name
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        period.periodKey,
        period.label,
        period.start.toISOString(),
        period.end.toISOString(),
        paymentIds.length,
        reportIds.length,
        Number(clearedAmount.toFixed(2)),
        Boolean(includeActivePayments || includeCurrentMonth),
        admin?.id || null,
        admin?.full_name || 'Administrator',
      ]
    );

    // 6. Write immutable audit log
    await tx.query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, $3, 'payment_cycle', $4, $5, $6)`,
      [
        admin?.id || null,
        admin?.full_name || 'Administrator',
        clearOrders ? 'payment_and_order_history_cleared' : 'payment_history_cleared',
        resetRes.rows[0].id,
        JSON.stringify({
          period_label: period.label,
          start_date: period.startDate,
          end_date: period.endDate,
          cleared_payments_count: paymentIds.length,
          cleared_orders_count: clearedOrdersCount,
          cleared_reports_count: reportIds.length,
          cleared_amount: Number(clearedAmount.toFixed(2)),
          clear_orders: Boolean(clearOrders),
        }),
        ipAddress,
      ]
    );

    return {
      reset: {
        ...resetRes.rows[0],
        cleared_amount: Number(resetRes.rows[0].cleared_amount || 0),
      },
      cleared_payments_count: paymentIds.length,
      cleared_orders_count: clearedOrdersCount,
      cleared_reports_count: reportIds.length,
      cleared_amount: Number(clearedAmount.toFixed(2)),
      period_label: period.label,
    };
  });

  // Clean up deleted report files from storage AFTER transaction commit
  for (const pathItem of filesToDelete) {
    await storageService.deleteReportFile(pathItem);
  }

  realtimeService.emitAdminEvent('history_cleared', {
    period_label: result.period_label,
    cleared_payments_count: result.cleared_payments_count,
    cleared_orders_count: result.cleared_orders_count,
  });

  return result;
}

module.exports = {
  resolvePeriodRange,
  getFilteredReportSummary,
  buildPaymentExcelBuffer,
  generateAndSendPaymentReport,
  listReportHistory,
  getReportDownload,
  resendReportToTelegram,
  previewClearHistory,
  clearPaymentHistory,
};
