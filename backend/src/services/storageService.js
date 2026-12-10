const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const config = require('../config/env');

let supabaseClient = null;

function getSupabase() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

function ensureLocalDir(subDir) {
  const dir = path.join(UPLOADS_ROOT, subDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSafeExtension(originalName, mimetype) {
  const extFromName = path.extname(originalName || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.pdf'].includes(extFromName)) {
    return extFromName;
  }
  const map = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
  };
  return map[mimetype] || '.bin';
}

/**
 * Upload a public asset (product photo, shop logo, KHQR code).
 * Uses Supabase Storage when configured; falls back to local disk (/uploads/...) in dev.
 */
async function uploadPublicFile(file, folder = 'products') {
  const ext = getSafeExtension(file.originalname, file.mimetype);
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  const storagePath = `${folder}/${filename}`;

  const supabase = getSupabase();
  if (supabase) {
    const { error } = await supabase.storage
      .from(config.supabasePublicBucket)
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }

    const { data } = supabase.storage
      .from(config.supabasePublicBucket)
      .getPublicUrl(storagePath);

    return {
      url: data.publicUrl,
      storagePath,
      provider: 'supabase',
    };
  }

  // Local disk fallback
  const dir = ensureLocalDir(folder);
  const fullPath = path.join(dir, filename);
  fs.writeFileSync(fullPath, file.buffer);
  return {
    url: `/uploads/${folder}/${filename}`,
    storagePath: `${folder}/${filename}`,
    provider: 'local',
  };
}

/**
 * Upload a sensitive customer KHQR payment proof.
 * Stored in a PRIVATE bucket on Supabase (or protected private local directory) —
 * never exposed publicly without admin authorization!
 */
async function uploadPaymentProof(file, orderNumber) {
  const ext = getSafeExtension(file.originalname, file.mimetype);
  const safeOrder = String(orderNumber || 'order').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safeOrder}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const storagePath = `proofs/${filename}`;

  const supabase = getSupabase();
  if (supabase) {
    const { error } = await supabase.storage
      .from(config.supabasePrivateBucket)
      .upload(storagePath, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (error) {
      throw new Error(`Supabase private proof upload failed: ${error.message}`);
    }

    return {
      url: null, // Generated on-demand via signed URL for admins only
      storagePath,
      provider: 'supabase',
    };
  }

  const dir = ensureLocalDir('proofs');
  const fullPath = path.join(dir, filename);
  fs.writeFileSync(fullPath, file.buffer);
  return {
    url: null,
    storagePath: `proofs/${filename}`,
    provider: 'local',
  };
}

/**
 * Resolve a short-lived signed URL (Supabase) or admin-protected stream URL (local) for a payment proof.
 */
async function getPaymentProofAccessUrl(paymentId, storagePath) {
  if (!storagePath) return null;
  const supabase = getSupabase();
  if (supabase) {
    const { data, error } = await supabase.storage
      .from(config.supabasePrivateBucket)
      .createSignedUrl(storagePath, 60 * 15); // 15 min signed URL
    if (!error && data?.signedUrl) {
      return data.signedUrl;
    }
  }
  return `/api/admin/payments/${paymentId}/proof`;
}

function resolveLocalFilePath(storagePath) {
  if (!storagePath) return null;
  const clean = String(storagePath).replace(/^\/+/, '').replace(/^uploads\/+/, '');
  const resolved = path.resolve(UPLOADS_ROOT, clean);
  // Prevent path traversal
  if (!resolved.startsWith(UPLOADS_ROOT)) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

/**
 * Resolve an image URL to either an absolute HTTPS URL (for Telegram URL fetch)
 * or a local filesystem path (for Telegram multipart upload).
 */
function resolveImageSourceForTelegram(imageUrl) {
  if (!imageUrl) return null;
  const str = String(imageUrl).trim();

  if (/^https?:\/\//i.test(str)) {
    // Localhost URLs cannot be fetched by Telegram's cloud servers; convert if matching local uploads
    const localUploadMatch = str.match(/\/uploads\/(.+)$/);
    if (localUploadMatch && /localhost|127\.0\.0\.1/i.test(str)) {
      const localPath = resolveLocalFilePath(localUploadMatch[1]);
      if (localPath) return { type: 'file', path: localPath };
    }
    return { type: 'url', url: str };
  }

  if (str.startsWith('/uploads/')) {
    const localPath = resolveLocalFilePath(str.slice('/uploads/'.length));
    if (localPath) return { type: 'file', path: localPath };
    if (config.backendPublicUrl && !/localhost|127\.0\.0\.1/i.test(config.backendPublicUrl)) {
      return { type: 'url', url: `${config.backendPublicUrl}${str}` };
    }
  }

  if (str.startsWith('/images/')) {
    const seedPath = resolveLocalFilePath(`seed/${path.basename(str)}`);
    if (seedPath) return { type: 'file', path: seedPath };
    if (config.frontendUrl && !/localhost|127\.0\.0\.1/i.test(config.frontendUrl)) {
      return { type: 'url', url: `${config.frontendUrl}${str}` };
    }
  }

  return null;
}

/**
 * Save a generated Excel (.xlsx) report buffer privately (Supabase private bucket or local uploads/reports).
 */
async function uploadReportFile(buffer, filename) {
  const safeName = String(filename || 'Payment_Report.xlsx').replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
  const storagePath = `reports/${uniqueName}`;

  const supabase = getSupabase();
  if (supabase) {
    const { error } = await supabase.storage
      .from(config.supabasePrivateBucket)
      .upload(storagePath, buffer, {
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        upsert: false,
      });

    if (error) {
      throw new Error(`Supabase report upload failed: ${error.message}`);
    }
    return { storagePath, provider: 'supabase' };
  }

  const dir = ensureLocalDir('reports');
  const fullPath = path.join(dir, uniqueName);
  fs.writeFileSync(fullPath, buffer);
  return { storagePath, provider: 'local' };
}

/**
 * Read a saved Excel (.xlsx) report buffer for admin download or Telegram resend.
 */
async function readReportFile(storagePath) {
  if (!storagePath) return null;
  const supabase = getSupabase();
  if (supabase) {
    const { data, error } = await supabase.storage
      .from(config.supabasePrivateBucket)
      .download(storagePath);
    if (!error && data) {
      const arrayBuf = await data.arrayBuffer();
      return Buffer.from(arrayBuf);
    }
  }

  const localPath = resolveLocalFilePath(storagePath);
  if (!localPath) return null;
  return fs.readFileSync(localPath);
}

/**
 * Delete a saved report file from storage (used when clearing report history).
 */
async function deleteReportFile(storagePath) {
  if (!storagePath) return;
  const supabase = getSupabase();
  if (supabase) {
    await supabase.storage.from(config.supabasePrivateBucket).remove([storagePath]).catch(() => {});
    return;
  }
  const localPath = resolveLocalFilePath(storagePath);
  if (localPath && fs.existsSync(localPath)) {
    try {
      fs.unlinkSync(localPath);
    } catch (_) {
      // ignore unlink error
    }
  }
}

module.exports = {
  UPLOADS_ROOT,
  uploadPublicFile,
  uploadPaymentProof,
  getPaymentProofAccessUrl,
  resolveLocalFilePath,
  resolveImageSourceForTelegram,
  uploadReportFile,
  readReportFile,
  deleteReportFile,
};
