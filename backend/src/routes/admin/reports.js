const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const reportService = require('../../services/reportService');

const router = express.Router();
router.use(requireAdminAuth);

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/admin/reports/summary
 * Supports preset (this_month, last_month, last_3_months, last_6_months, this_year, custom)
 * plus startDate & endDate (or legacy days fallback).
 */
router.get('/summary', async (req, res, next) => {
  try {
    const { preset, startDate = '', endDate = '', month = '', days } = req.query;

    // Backward-compatible support if a caller passes only ?days=30
    let resolvedPreset = preset;
    let resolvedStart = startDate;
    let resolvedEnd = endDate;
    if (!preset && !month && !startDate && days) {
      const n = Math.min(365, Math.max(7, parseInt(days, 10) || 30));
      const end = new Date();
      const start = new Date(Date.now() - n * 24 * 60 * 60 * 1000);
      resolvedPreset = 'custom';
      resolvedStart = start.toISOString().slice(0, 10);
      resolvedEnd = end.toISOString().slice(0, 10);
    }

    const summary = await reportService.getFilteredReportSummary({
      preset: resolvedPreset || 'this_month',
      startDate: resolvedStart,
      endDate: resolvedEnd,
      month,
    });

    return res.json(summary);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/reports/excel
 * Generates a styled .xlsx Payment Report, saves report history in DB, and sends it to the Telegram group.
 */
router.post('/excel', async (req, res, next) => {
  try {
    const {
      preset = 'this_month',
      startDate = '',
      endDate = '',
      month = '',
      sendToTelegram = true,
    } = req.body || {};

    const result = await reportService.generateAndSendPaymentReport({
      preset,
      startDate,
      endDate,
      month,
      sendToTelegram: sendToTelegram !== false,
      admin: req.admin,
      ipAddress: req.ip,
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/reports/history
 * Lists previously generated Excel payment reports and their Telegram delivery statuses.
 */
router.get('/history', async (_req, res, next) => {
  try {
    const reports = await reportService.listReportHistory();
    return res.json({ reports });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/reports/history/:id/download
 * Downloads a previously generated .xlsx report file.
 */
router.get('/history/:id/download', async (req, res, next) => {
  try {
    const { report, buffer } = await reportService.getReportDownload(req.params.id);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/reports/history/:id/resend-telegram
 * Resends a saved Excel report to the configured Telegram group.
 */
router.post('/history/:id/resend-telegram', async (req, res, next) => {
  try {
    const result = await reportService.resendReportToTelegram(
      req.params.id,
      req.admin,
      req.ip
    );
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/reports/clear-history/preview
 * Dry-run count of payments, reports, and pending Telegram deliveries for the selected period.
 */
router.post('/clear-history/preview', async (req, res, next) => {
  try {
    const {
      month = '',
      startDate = '',
      endDate = '',
      includeActivePayments = false,
      includeCurrentMonth = false,
      clearOrders = false,
    } = req.body || {};

    const preview = await reportService.previewClearHistory({
      month,
      startDate,
      endDate,
      includeActivePayments: Boolean(includeActivePayments),
      includeCurrentMonth: Boolean(includeCurrentMonth),
      clearOrders: Boolean(clearOrders),
    });

    return res.json(preview);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/reports/clear-history
 * Transactionally clears ONLY the selected period's payment history, report history,
 * and (optionally) order history while protecting products, customers, delivery zones & settings.
 */
router.post('/clear-history', async (req, res, next) => {
  try {
    const {
      month = '',
      startDate = '',
      endDate = '',
      includeActivePayments = false,
      includeCurrentMonth = false,
      confirmPendingReports = false,
      clearOrders = false,
    } = req.body || {};

    const result = await reportService.clearPaymentHistory({
      month,
      startDate,
      endDate,
      includeActivePayments: Boolean(includeActivePayments),
      includeCurrentMonth: Boolean(includeCurrentMonth),
      confirmPendingReports: Boolean(confirmPendingReports),
      clearOrders: Boolean(clearOrders),
      admin: req.admin,
      ipAddress: req.ip,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/reports/export/csv
 * Preserves existing CSV / legacy XLS order & product exports.
 */
router.get('/export/csv', async (req, res, next) => {
  try {
    const { type = 'orders', format = 'csv' } = req.query;
    const isExcel = format === 'xls';

    if (type === 'products') {
      const prodRes = await query(
        `SELECT oi.product_name, SUM(oi.quantity)::int AS units_sold, COALESCE(SUM(oi.line_total), 0) AS revenue
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.order_status NOT IN ('cancelled', 'rejected')
         GROUP BY oi.product_name
         ORDER BY revenue DESC`
      );
      const header = ['Product Name', 'Units Sold', 'Total Revenue (USD)'];

      if (isExcel) {
        const htmlRows = prodRes.rows
          .map(
            (r) =>
              `<tr><td>${String(r.product_name).replace(/</g, '&lt;')}</td><td>${r.units_sold}</td><td>${Number(r.revenue).toFixed(2)}</td></tr>`
          )
          .join('');
        const xls = `\uFEFF<html><head><meta charset="UTF-8"></head><body><table border="1"><thead><tr><th>Product Name</th><th>Units Sold</th><th>Total Revenue (USD)</th></tr></thead><tbody>${htmlRows}</tbody></table></body></html>`;
        res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="june-product-sales.xls"');
        return res.send(xls);
      }

      const lines = [
        header.join(','),
        ...prodRes.rows.map((r) =>
          [r.product_name, r.units_sold, Number(r.revenue).toFixed(2)].map(escapeCsvCell).join(',')
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="june-product-sales.csv"');
      return res.send(`\uFEFF${lines.join('\r\n')}`);
    }

    const ordersRes = await query(
      `SELECT o.order_number, o.created_at, o.customer_name, o.customer_phone,
              o.subtotal, o.discount, o.delivery_fee, o.total,
              o.payment_method, o.payment_status, o.order_status,
              dz.province, dz.zone_name
       FROM orders o
       LEFT JOIN delivery_zones dz ON dz.id = o.delivery_zone_id
       ORDER BY o.created_at DESC
       LIMIT 2000`
    );

    const header = [
      'Order Number',
      'Date (ISO)',
      'Customer Name',
      'Phone',
      'Province',
      'Delivery Zone',
      'Subtotal',
      'Discount',
      'Delivery Fee',
      'Total',
      'Payment Method',
      'Payment Status',
      'Order Status',
    ];

    if (isExcel) {
      const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const htmlRows = ordersRes.rows
        .map(
          (o) =>
            `<tr><td>${esc(o.order_number)}</td><td>${new Date(o.created_at).toISOString()}</td><td>${esc(o.customer_name)}</td><td>${esc(o.customer_phone)}</td><td>${esc(o.province)}</td><td>${esc(o.zone_name)}</td><td>${Number(o.subtotal).toFixed(2)}</td><td>${Number(o.discount).toFixed(2)}</td><td>${Number(o.delivery_fee).toFixed(2)}</td><td>${Number(o.total).toFixed(2)}</td><td>${esc(o.payment_method)}</td><td>${esc(o.payment_status)}</td><td>${esc(o.order_status)}</td></tr>`
        )
        .join('');
      const ths = header.map((h) => `<th>${h}</th>`).join('');
      const xls = `\uFEFF<html><head><meta charset="UTF-8"></head><body><table border="1"><thead><tr>${ths}</tr></thead><tbody>${htmlRows}</tbody></table></body></html>`;
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="june-orders-report.xls"');
      return res.send(xls);
    }

    const lines = [
      header.join(','),
      ...ordersRes.rows.map((o) =>
        [
          o.order_number,
          new Date(o.created_at).toISOString(),
          o.customer_name,
          o.customer_phone,
          o.province || '',
          o.zone_name || '',
          Number(o.subtotal).toFixed(2),
          Number(o.discount).toFixed(2),
          Number(o.delivery_fee).toFixed(2),
          Number(o.total).toFixed(2),
          o.payment_method,
          o.payment_status,
          o.order_status,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="june-orders-report.csv"');
    return res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
