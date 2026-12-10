-- ============================================================================
-- MIGRATION 003: CUSTOMER ACCOUNTS, DB SESSIONS, LOGIN HISTORY & MINI APP
-- Safe additive migration — preserves all existing orders, customers, and data.
-- ============================================================================

-- 1. Upgrade customers table to support optional Web & Telegram Mini App accounts
--    while keeping guest checkout 100% functional (email & password_hash nullable).
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email VARCHAR(255);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_user_id BIGINT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_username VARCHAR(120);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_first_name VARCHAR(120);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_photo_url TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'customer';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_email_unique
    ON customers (LOWER(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_telegram_user_id_unique
    ON customers (telegram_user_id) WHERE telegram_user_id IS NOT NULL;

-- 2. Database-backed User Sessions (real expiration, revocation & multi-device logout)
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_type VARCHAR(20) NOT NULL CHECK (user_type IN ('customer', 'admin')),
    user_id UUID NOT NULL,
    token_jti VARCHAR(96) NOT NULL UNIQUE,
    auth_method VARCHAR(30) NOT NULL DEFAULT 'password'
        CHECK (auth_method IN ('password', 'telegram_mini_app')),
    ip_address VARCHAR(64),
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_type, user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_jti ON user_sessions(token_jti);

-- 3. Login History (audit trail for Web & Telegram Mini App logins)
CREATE TABLE IF NOT EXISTS login_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_type VARCHAR(20) NOT NULL CHECK (user_type IN ('customer', 'admin')),
    user_id UUID,
    identifier VARCHAR(255),
    auth_method VARCHAR(30) NOT NULL DEFAULT 'password'
        CHECK (auth_method IN ('password', 'telegram_mini_app')),
    status VARCHAR(20) NOT NULL CHECK (status IN ('success', 'failed')),
    failure_reason TEXT,
    ip_address VARCHAR(64),
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_type, user_id, created_at DESC);

-- 4. Default Notification & Telegram Mini App Settings (admin-manageable)
INSERT INTO settings (key, value, description, is_public) VALUES
    ('notify_on_registration', 'true', 'Send Telegram admin alert when a new customer registers', FALSE),
    ('notify_on_new_order', 'true', 'Send Telegram admin alert when a new order is placed', FALSE),
    ('notify_on_status_change', 'true', 'Send Telegram notification to customer on order status updates', FALSE),
    ('notify_on_payment_proof', 'true', 'Send Telegram admin alert when KHQR payment proof is uploaded', FALSE),
    ('mini_app_url', '', 'Public HTTPS URL launched by the Telegram Mini App button', TRUE)
ON CONFLICT (key) DO NOTHING;
