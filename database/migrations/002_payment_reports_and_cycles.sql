-- ============================================================================
-- MIGRATION 002: EXCEL PAYMENT REPORT HISTORY & PAYMENT CYCLE RESETS
-- ============================================================================

-- 1. Saved Excel (.xlsx) Payment Reports & Telegram Delivery Status
CREATE TABLE IF NOT EXISTS payment_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    filename VARCHAR(255) NOT NULL,
    period_preset VARCHAR(40) NOT NULL DEFAULT 'this_month',
    period_label VARCHAR(120) NOT NULL,
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    record_count INTEGER NOT NULL DEFAULT 0,
    total_collected NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_pending NUMERIC(12, 2) NOT NULL DEFAULT 0,
    file_storage_path TEXT NOT NULL,
    telegram_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (telegram_status IN ('pending', 'sent', 'failed', 'skipped')),
    telegram_chat_id BIGINT,
    telegram_message_id BIGINT,
    telegram_error TEXT,
    created_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    created_by_name VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_reports_created ON payment_reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_reports_period ON payment_reports(period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_payment_reports_tg_status ON payment_reports(telegram_status);

-- 2. Cleared Payment Periods / Fresh Payment Cycle Audit Table
CREATE TABLE IF NOT EXISTS payment_cycle_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    period_key VARCHAR(64) NOT NULL,
    period_label VARCHAR(120) NOT NULL,
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    cleared_payments_count INTEGER NOT NULL DEFAULT 0,
    cleared_reports_count INTEGER NOT NULL DEFAULT 0,
    cleared_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    included_active_records BOOLEAN NOT NULL DEFAULT FALSE,
    cleared_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    cleared_by_name VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_cycle_resets_created ON payment_cycle_resets(created_at DESC);
