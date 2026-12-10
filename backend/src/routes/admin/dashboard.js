const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');

const router = express.Router();
router.use(requireAdminAuth);

router.get('/', async (_req, res, next) => {
  try {
    const [kpiRes, prodCountRes, lowStockRes, recentOrdersRes, bestSellersRes, monthlySeriesRes] = await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS total_orders,
           COUNT(*) FILTER (WHERE order_status = 'pending')::int AS pending_orders,
           COUNT(*) FILTER (WHERE order_status = 'delivered')::int AS completed_orders,
           COUNT(*) FILTER (WHERE order_status IN ('confirmed', 'processing', 'shipped'))::int AS active_orders,
           COALESCE(SUM(total) FILTER (WHERE order_status NOT IN ('cancelled', 'rejected')), 0) AS total_sales,
           COALESCE(SUM(total) FILTER (
             WHERE order_status NOT IN ('cancelled', 'rejected')
             AND created_at >= date_trunc('month', NOW())
           ), 0) AS monthly_revenue,
           COUNT(*) FILTER (WHERE payment_status = 'submitted')::int AS pending_payment_reviews
         FROM orders`
      ),
      query(`SELECT COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS total_products FROM products`),
      query(
        `SELECT p.id, p.sku, p.name, inv.quantity, inv.low_stock_threshold,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id
                 ORDER BY pi.is_primary DESC, pi.display_order ASC LIMIT 1) AS primary_image
         FROM products p
         INNER JOIN inventory inv ON inv.product_id = p.id
         WHERE p.is_archived = FALSE AND inv.quantity <= inv.low_stock_threshold
         ORDER BY inv.quantity ASC, p.name ASC
         LIMIT 10`
      ),
      query(
        `SELECT o.id, o.order_number, o.customer_name, o.customer_phone, o.total,
                o.payment_method, o.payment_status, o.order_status, o.created_at,
                EXISTS (
                  SELECT 1 FROM telegram_connections tc
                  WHERE tc.order_id = o.id AND tc.connection_status = 'connected'
                ) AS telegram_connected
         FROM orders o
         ORDER BY o.created_at DESC
         LIMIT 8`
      ),
      query(
        `SELECT oi.product_id, oi.product_name,
                SUM(oi.quantity)::int AS units_sold,
                SUM(oi.line_total) AS revenue,
                MAX(oi.product_image_url) AS product_image_url
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.order_status NOT IN ('cancelled', 'rejected')
         GROUP BY oi.product_id, oi.product_name
         ORDER BY units_sold DESC, revenue DESC
         LIMIT 6`
      ),
      query(
        `SELECT TO_CHAR(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS orders,
                COALESCE(SUM(total), 0) AS revenue
         FROM orders
         WHERE order_status NOT IN ('cancelled', 'rejected')
           AND created_at >= NOW() - INTERVAL '14 days'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
    ]);

    const kpi = kpiRes.rows[0] || {};
    return res.json({
      kpis: {
        total_orders: Number(kpi.total_orders || 0),
        pending_orders: Number(kpi.pending_orders || 0),
        completed_orders: Number(kpi.completed_orders || 0),
        active_orders: Number(kpi.active_orders || 0),
        total_sales: Number(kpi.total_sales || 0),
        monthly_revenue: Number(kpi.monthly_revenue || 0),
        total_products: Number(prodCountRes.rows[0]?.total_products || 0),
        pending_payment_reviews: Number(kpi.pending_payment_reviews || 0),
        low_stock_count: lowStockRes.rows.length,
      },
      low_stock_alerts: lowStockRes.rows,
      recent_orders: recentOrdersRes.rows.map((o) => ({ ...o, total: Number(o.total) })),
      best_selling_products: bestSellersRes.rows.map((b) => ({ ...b, revenue: Number(b.revenue) })),
      sales_last_14_days: monthlySeriesRes.rows.map((d) => ({ ...d, revenue: Number(d.revenue) })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
