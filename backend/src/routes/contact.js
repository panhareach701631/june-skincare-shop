const express = require('express');
const { query } = require('../config/db');
const { checkoutLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.post('/', checkoutLimiter, async (req, res, next) => {
  try {
    const fullName = String(req.body?.full_name || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();

    if (fullName.length < 2 || message.length < 5) {
      return res.status(400).json({ error: 'Please provide your name and a message (at least 5 characters).' });
    }

    const inserted = await query(
      `INSERT INTO contact_messages (full_name, phone, email, subject, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [fullName.slice(0, 150), phone.slice(0, 30) || null, email.slice(0, 255) || null, subject.slice(0, 200) || null, message.slice(0, 2000)]
    );

    return res.status(201).json({
      id: inserted.rows[0].id,
      message: 'Thank you for reaching out to June Skincare Shop. Our team will respond shortly.',
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
