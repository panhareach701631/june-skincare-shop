const express = require('express');
const { query } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const paymentService = require('../../services/paymentService');
const storageService = require('../../services/storageService');
const { isUuid } = require('../../utils/validators');

const router = express.Router();
router.use(requireAdminAuth);

router.get('/', async (req, res, next) => {
  try {
    const { status = '', method = '' } = req.query;
    const conditions = [];
    const params = [];

    if (status) {
      params.push(String(status).trim());
      conditions.push(`p.status = $${params.length}`);
    }
    if (method) {
      params.push(String(method).trim().toUpperCase());
      conditions.push(`p.payment_method = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rowsRes = await query(
      `SELECT p.*,
              o.order_number, o.customer_name, o.customer_phone, o.order_status, o.created_at AS order_created_at,
              au.full_name AS verified_by_name
       FROM payments p
       INNER JOIN orders o ON o.id = p.order_id
       LEFT JOIN admin_users au ON au.id = p.verified_by
       ${where}
       ORDER BY
         CASE WHEN p.status = 'submitted' THEN 0 WHEN p.status = 'pending' THEN 1 ELSE 2 END,
         p.updated_at DESC
       LIMIT 100`,
      params
    );

    const payments = await Promise.all(
      rowsRes.rows.map(async (p) => ({
        ...p,
        amount: Number(p.amount),
        proof_access_url: p.proof_storage_path
          ? await storageService.getPaymentProofAccessUrl(p.id, p.proof_storage_path)
          : null,
      }))
    );

    const summaryRes = await query(
      `SELECT
         COUNT(*) FILTER (WHERE payment_method = 'KHQR' AND status = 'submitted')::int AS khqr_submitted_count,
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
         COUNT(*) FILTER (WHERE status IN ('verified', 'paid'))::int AS collected_count,
         COALESCE(SUM(amount) FILTER (WHERE status IN ('verified', 'paid')), 0) AS collected_total,
         COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_count
       FROM payments`
    );
    const s = summaryRes.rows[0] || {};

    return res.json({
      payments,
      summary: {
        khqr_submitted_count: Number(s.khqr_submitted_count || 0),
        pending_count: Number(s.pending_count || 0),
        collected_count: Number(s.collected_count || 0),
        collected_total: Number(s.collected_total || 0),
        rejected_count: Number(s.rejected_count || 0),
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/admin/payments/:paymentId/proof
 * Streams locally stored private payment proof ONLY to authenticated admins.
 */
router.get('/:paymentId/proof', async (req, res, next) => {
  try {
    const paymentId = req.params.paymentId;
    if (!isUuid(paymentId)) return res.status(400).json({ error: 'Invalid payment ID.' });

    const payRes = await query(`SELECT proof_storage_path FROM payments WHERE id = $1`, [paymentId]);
    if (payRes.rows.length === 0 || !payRes.rows[0].proof_storage_path) {
      return res.status(404).json({ error: 'Payment proof not found.' });
    }

    const localPath = storageService.resolveLocalFilePath(payRes.rows[0].proof_storage_path);
    if (!localPath) {
      return res.status(404).json({ error: 'Proof file not found on local storage.' });
    }

    return res.sendFile(localPath);
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/payments/:orderId/review
 * Admin verifies KHQR payment, rejects payment, or marks COD payment as paid.
 */
router.patch('/:orderId/review', async (req, res, next) => {
  try {
    const orderId = req.params.orderId;
    const { status, note, rejection_reason, transaction_reference, auto_confirm_order } = req.body || {};
    if (!status) return res.status(400).json({ error: 'Target payment status is required.' });

    const result = await paymentService.reviewPayment({
      orderId,
      status: String(status).trim().toLowerCase(),
      actorType: 'admin_web',
      actorId: req.admin.id,
      actorName: req.admin.full_name,
      note: note ? String(note).trim() : null,
      rejectionReason: rejection_reason ? String(rejection_reason).trim() : null,
      transactionReference: transaction_reference !== undefined ? String(transaction_reference).trim() : undefined,
      autoConfirmOrder: Boolean(auto_confirm_order),
      ipAddress: req.ip,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
