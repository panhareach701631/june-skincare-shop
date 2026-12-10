-- ============================================================================
-- SUPABASE STORAGE BUCKETS & SECURITY POLICIES FOR JUNE SKINCARE SHOP
-- Run in Supabase SQL Editor after creating your Supabase project.
-- ============================================================================

-- 1. Public bucket for product photography, branding logo, and KHQR display image
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'june-public-assets',
    'june-public-assets',
    TRUE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 2. Private bucket for sensitive customer KHQR payment proof screenshots
-- Accessed ONLY via backend using SUPABASE_SERVICE_ROLE_KEY and signed URLs
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'june-payment-proofs',
    'june-payment-proofs',
    FALSE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Public read policy ONLY for june-public-assets
DROP POLICY IF EXISTS "Public read product & shop assets" ON storage.objects;
CREATE POLICY "Public read product & shop assets"
ON storage.objects FOR SELECT
USING (bucket_id = 'june-public-assets');

-- No anonymous write/delete policies; all uploads go through the authenticated Express backend
-- using SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS safely on the server side).
