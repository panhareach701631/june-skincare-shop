const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config/env');
const { apiGeneralLimiter } = require('./middleware/rateLimiter');
const { errorHandler } = require('./middleware/errorHandler');

const healthRoutes = require('./routes/health');
const productsRoutes = require('./routes/products');
const deliveryZonesRoutes = require('./routes/deliveryZones');
const settingsRoutes = require('./routes/settings');
const ordersRoutes = require('./routes/orders');
const authRoutes = require('./routes/auth');
const realtimeRoutes = require('./routes/realtime');
const telegramWebhookRoutes = require('./routes/telegramWebhook');
const contactRoutes = require('./routes/contact');

const adminAuthRoutes = require('./routes/admin/auth');
const adminDashboardRoutes = require('./routes/admin/dashboard');
const adminProductsRoutes = require('./routes/admin/products');
const adminOrdersRoutes = require('./routes/admin/orders');
const adminPaymentsRoutes = require('./routes/admin/payments');
const adminDeliveryRoutes = require('./routes/admin/delivery');
const adminReportsRoutes = require('./routes/admin/reports');
const adminSettingsRoutes = require('./routes/admin/settings');
const adminCustomersRoutes = require('./routes/admin/customers');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/+$/, '');
        if (
          config.corsOrigins.includes('*') ||
          config.corsOrigins.includes(clean) ||
          (!config.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean))
        ) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Serve ONLY public asset folders (/uploads/seed, /uploads/products, /uploads/branding).
  // NEVER serve /uploads/proofs publicly — payment proofs are strictly admin-authenticated!
  const uploadsDir = path.resolve(__dirname, '../uploads');
  app.use('/uploads/seed', express.static(path.join(uploadsDir, 'seed'), { maxAge: '7d' }));
  app.use('/uploads/products', express.static(path.join(uploadsDir, 'products'), { maxAge: '7d' }));
  app.use('/uploads/branding', express.static(path.join(uploadsDir, 'branding'), { maxAge: '7d' }));

  // Ultra-fast zero-DB ping endpoint for free keep-alive monitors (cron-job.org / UptimeRobot)
  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true, service: 'june-skincare-shop-api', timestamp: new Date().toISOString() });
  });

  // Rate limit public API (webhook & SSE stream exempt so burst updates and live connections are never dropped)
  app.use('/api/telegram', telegramWebhookRoutes);
  app.use('/api/realtime', realtimeRoutes);
  app.use('/api', apiGeneralLimiter);

  // Public & Customer Auth API routes
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/products', productsRoutes);
  app.use('/api/delivery-zones', deliveryZonesRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/orders', ordersRoutes);
  app.use('/api/contact', contactRoutes);

  // Secure Admin API routes
  app.use('/api/admin/auth', adminAuthRoutes);
  app.use('/api/admin/dashboard', adminDashboardRoutes);
  app.use('/api/admin/products', adminProductsRoutes);
  app.use('/api/admin/orders', adminOrdersRoutes);
  app.use('/api/admin/payments', adminPaymentsRoutes);
  app.use('/api/admin/delivery', adminDeliveryRoutes);
  app.use('/api/admin/reports', adminReportsRoutes);
  app.use('/api/admin/settings', adminSettingsRoutes);
  app.use('/api/admin/customers', adminCustomersRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
