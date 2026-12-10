const express = require('express');
const crypto = require('crypto');
const { query, withTransaction } = require('../../config/db');
const { requireAdminAuth } = require('../../middleware/auth');
const { uploadImage } = require('../../middleware/upload');
const storageService = require('../../services/storageService');
const { slugify } = require('../../utils/formatters');
const { isUuid } = require('../../utils/validators');

const router = express.Router();
router.use(requireAdminAuth);

// --- Categories & Brands helpers ---
router.get('/taxonomy', async (_req, res, next) => {
  try {
    const [categories, brands] = await Promise.all([
      query(`SELECT * FROM categories ORDER BY display_order ASC, name ASC`),
      query(`SELECT * FROM brands ORDER BY name ASC`),
    ]);
    return res.json({ categories: categories.rows, brands: brands.rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/categories', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const slug = slugify(req.body?.slug || name);
    const description = req.body?.description ? String(req.body.description).trim() : null;

    const inserted = await query(
      `INSERT INTO categories (name, slug, description) VALUES ($1, $2, $3) RETURNING *`,
      [name, slug, description]
    );
    return res.status(201).json({ category: inserted.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Category already exists.' });
    return next(err);
  }
});

router.post('/brands', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Brand name is required.' });
    const slug = slugify(req.body?.slug || name);
    const country = req.body?.country ? String(req.body.country).trim() : null;
    const description = req.body?.description ? String(req.body.description).trim() : null;

    const inserted = await query(
      `INSERT INTO brands (name, slug, country, description) VALUES ($1, $2, $3, $4) RETURNING *`,
      [name, slug, country, description]
    );
    return res.status(201).json({ brand: inserted.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Brand already exists.' });
    return next(err);
  }
});

// --- Products CRUD ---
router.get('/', async (req, res, next) => {
  try {
    const { search = '', includeArchived = 'false' } = req.query;
    const conditions = [];
    const params = [];

    if (includeArchived !== 'true') {
      conditions.push('p.is_archived = FALSE');
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const prodRes = await query(
      `SELECT p.*,
              c.name AS category_name,
              b.name AS brand_name,
              COALESCE(inv.quantity, 0) AS stock_quantity,
              COALESCE(inv.low_stock_threshold, 5) AS low_stock_threshold
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN inventory inv ON inv.product_id = p.id
       ${where}
       ORDER BY p.created_at DESC`,
      params
    );

    const productIds = prodRes.rows.map((p) => p.id);
    const imagesByProduct = {};
    if (productIds.length > 0) {
      const imgsRes = await query(
        `SELECT * FROM product_images WHERE product_id = ANY($1::uuid[]) ORDER BY is_primary DESC, display_order ASC`,
        [productIds]
      );
      for (const img of imgsRes.rows) {
        if (!imagesByProduct[img.product_id]) imagesByProduct[img.product_id] = [];
        imagesByProduct[img.product_id].push(img);
      }
    }

    return res.json({
      products: prodRes.rows.map((p) => ({
        ...p,
        price: Number(p.price),
        discount_price: p.discount_price !== null ? Number(p.discount_price) : null,
        stock_quantity: Number(p.stock_quantity),
        low_stock_threshold: Number(p.low_stock_threshold),
        images: imagesByProduct[p.id] || [],
        primary_image: imagesByProduct[p.id]?.[0]?.image_url || null,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const description = String(b.description || '').trim();
    const price = Number(b.price);
    const discountPrice = b.discount_price !== '' && b.discount_price !== null && b.discount_price !== undefined
      ? Number(b.discount_price)
      : null;

    if (!name || !description || Number.isNaN(price) || price < 0) {
      return res.status(400).json({ error: 'Name, description, and a valid non-negative price are required.' });
    }
    if (discountPrice !== null && (Number.isNaN(discountPrice) || discountPrice < 0 || discountPrice > price)) {
      return res.status(400).json({ error: 'Discount price must be between 0 and the regular price.' });
    }

    const sku = String(b.sku || `JUNE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`).trim();
    const slug = `${slugify(b.slug || name)}-${crypto.randomBytes(2).toString('hex')}`;
    const stockQty = Math.max(0, parseInt(b.stock_quantity ?? 0, 10) || 0);
    const lowStock = Math.max(0, parseInt(b.low_stock_threshold ?? 5, 10) || 5);

    const created = await withTransaction(async (tx) => {
      const prodRes = await tx.query(
        `INSERT INTO products (
           sku, name, slug, category_id, brand_id, price, discount_price,
           short_description, description, ingredients, benefits, usage_instructions,
           skin_type, volume_ml, is_featured, is_new_arrival, is_best_seller
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          sku,
          name,
          slug,
          isUuid(b.category_id) ? b.category_id : null,
          isUuid(b.brand_id) ? b.brand_id : null,
          price,
          discountPrice,
          b.short_description ? String(b.short_description).trim() : null,
          description,
          b.ingredients ? String(b.ingredients).trim() : null,
          b.benefits ? String(b.benefits).trim() : null,
          b.usage_instructions ? String(b.usage_instructions).trim() : null,
          b.skin_type ? String(b.skin_type).trim() : 'All Skin Types',
          b.volume_ml ? String(b.volume_ml).trim() : null,
          Boolean(b.is_featured),
          Boolean(b.is_new_arrival),
          Boolean(b.is_best_seller),
        ]
      );

      const product = prodRes.rows[0];
      await tx.query(
        `INSERT INTO inventory (product_id, quantity, low_stock_threshold) VALUES ($1, $2, $3)`,
        [product.id, stockQty, lowStock]
      );

      if (Array.isArray(b.image_urls)) {
        for (let i = 0; i < b.image_urls.length; i++) {
          const url = String(b.image_urls[i] || '').trim();
          if (!url) continue;
          await tx.query(
            `INSERT INTO product_images (product_id, image_url, alt_text, is_primary, display_order)
             VALUES ($1, $2, $3, $4, $5)`,
            [product.id, url, name, i === 0, i]
          );
        }
      }

      await tx.query(
        `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
         VALUES ('admin_web', $1, $2, 'product_created', 'product', $3, $4, $5)`,
        [req.admin.id, req.admin.full_name, product.id, JSON.stringify({ name, sku, price, stockQty }), req.ip]
      );

      return product;
    });

    return res.status(201).json({ product: created });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'A product with that SKU or slug already exists.' });
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const productId = req.params.id;
    if (!isUuid(productId)) return res.status(400).json({ error: 'Invalid product ID.' });

    const b = req.body || {};
    const price = Number(b.price);
    const discountPrice = b.discount_price !== '' && b.discount_price !== null && b.discount_price !== undefined
      ? Number(b.discount_price)
      : null;

    if (!b.name || !b.description || Number.isNaN(price) || price < 0) {
      return res.status(400).json({ error: 'Name, description, and valid price are required.' });
    }
    if (discountPrice !== null && (Number.isNaN(discountPrice) || discountPrice < 0 || discountPrice > price)) {
      return res.status(400).json({ error: 'Discount price must be between 0 and the regular price.' });
    }

    const updated = await withTransaction(async (tx) => {
      const prodRes = await tx.query(
        `UPDATE products
         SET name = $1,
             sku = COALESCE($2, sku),
             category_id = $3,
             brand_id = $4,
             price = $5,
             discount_price = $6,
             short_description = $7,
             description = $8,
             ingredients = $9,
             benefits = $10,
             usage_instructions = $11,
             skin_type = $12,
             volume_ml = $13,
             is_featured = $14,
             is_new_arrival = $15,
             is_best_seller = $16,
             is_archived = COALESCE($17, is_archived),
             updated_at = NOW()
         WHERE id = $18
         RETURNING *`,
        [
          String(b.name).trim(),
          b.sku ? String(b.sku).trim() : null,
          isUuid(b.category_id) ? b.category_id : null,
          isUuid(b.brand_id) ? b.brand_id : null,
          price,
          discountPrice,
          b.short_description ? String(b.short_description).trim() : null,
          String(b.description).trim(),
          b.ingredients ? String(b.ingredients).trim() : null,
          b.benefits ? String(b.benefits).trim() : null,
          b.usage_instructions ? String(b.usage_instructions).trim() : null,
          b.skin_type ? String(b.skin_type).trim() : 'All Skin Types',
          b.volume_ml ? String(b.volume_ml).trim() : null,
          Boolean(b.is_featured),
          Boolean(b.is_new_arrival),
          Boolean(b.is_best_seller),
          b.is_archived !== undefined ? Boolean(b.is_archived) : null,
          productId,
        ]
      );

      if (prodRes.rows.length === 0) return null;

      if (b.stock_quantity !== undefined) {
        const qty = Math.max(0, parseInt(b.stock_quantity, 10) || 0);
        const low = b.low_stock_threshold !== undefined ? Math.max(0, parseInt(b.low_stock_threshold, 10) || 5) : 5;
        await tx.query(
          `INSERT INTO inventory (product_id, quantity, low_stock_threshold, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (product_id) DO UPDATE SET quantity = $2, low_stock_threshold = $3, updated_at = NOW()`,
          [productId, qty, low]
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
         VALUES ('admin_web', $1, $2, 'product_updated', 'product', $3, $4, $5)`,
        [req.admin.id, req.admin.full_name, productId, JSON.stringify({ name: b.name, price, stock_quantity: b.stock_quantity }), req.ip]
      );

      return prodRes.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'Product not found.' });
    return res.json({ product: updated });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/admin/products/:id/images
 * Upload up to 6 real product images to Supabase Storage (or local fallback).
 */
router.post('/:id/images', uploadImage.array('images', 6), async (req, res, next) => {
  try {
    const productId = req.params.id;
    if (!isUuid(productId)) return res.status(400).json({ error: 'Invalid product ID.' });
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Please select at least one image to upload.' });
    }

    const prodRes = await query(`SELECT id, name FROM products WHERE id = $1`, [productId]);
    if (prodRes.rows.length === 0) return res.status(404).json({ error: 'Product not found.' });

    const existingCountRes = await query(
      `SELECT COUNT(*)::int AS cnt FROM product_images WHERE product_id = $1`,
      [productId]
    );
    let orderIdx = existingCountRes.rows[0]?.cnt || 0;

    const uploadedImages = [];
    for (const file of req.files) {
      const saved = await storageService.uploadPublicFile(file, 'products');
      const imgRes = await query(
        `INSERT INTO product_images (product_id, image_url, storage_path, alt_text, is_primary, display_order)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [productId, saved.url, saved.storagePath, prodRes.rows[0].name, orderIdx === 0, orderIdx]
      );
      uploadedImages.push(imgRes.rows[0]);
      orderIdx++;
    }

    return res.status(201).json({ images: uploadedImages });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id/images/:imageId', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id) || !isUuid(req.params.imageId)) {
      return res.status(400).json({ error: 'Invalid ID.' });
    }
    await query(`DELETE FROM product_images WHERE id = $1 AND product_id = $2`, [
      req.params.imageId,
      req.params.id,
    ]);
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/admin/products/:id/inventory
 * Quick stock quantity and low-stock threshold adjustment for Inventory management.
 */
router.patch('/:id/inventory', async (req, res, next) => {
  try {
    const productId = req.params.id;
    if (!isUuid(productId)) return res.status(400).json({ error: 'Invalid product ID.' });

    const quantity = Number(req.body?.quantity);
    const lowThreshold =
      req.body?.low_stock_threshold !== undefined
        ? Number(req.body.low_stock_threshold)
        : undefined;

    if (!Number.isInteger(quantity) || quantity < 0) {
      return res.status(400).json({ error: 'Stock quantity must be a whole number (0 or higher).' });
    }
    if (lowThreshold !== undefined && (!Number.isInteger(lowThreshold) || lowThreshold < 0)) {
      return res.status(400).json({ error: 'Low stock threshold must be 0 or higher.' });
    }

    const prodRes = await query(`SELECT id, name FROM products WHERE id = $1`, [productId]);
    if (prodRes.rows.length === 0) return res.status(404).json({ error: 'Product not found.' });

    const invRes = await query(
      `INSERT INTO inventory (product_id, quantity, low_stock_threshold, updated_at)
       VALUES ($1, $2, COALESCE($3, 5), NOW())
       ON CONFLICT (product_id) DO UPDATE SET
         quantity = $2,
         low_stock_threshold = COALESCE($3, inventory.low_stock_threshold),
         updated_at = NOW()
       RETURNING *`,
      [productId, quantity, lowThreshold !== undefined ? lowThreshold : null]
    );

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'inventory_updated', 'product', $3, $4, $5)`,
      [
        req.admin.id,
        req.admin.full_name,
        productId,
        JSON.stringify({ name: prodRes.rows[0].name, quantity, low_stock_threshold: lowThreshold }),
        req.ip,
      ]
    );

    return res.json({
      inventory: {
        ...invRes.rows[0],
        quantity: Number(invRes.rows[0].quantity),
        low_stock_threshold: Number(invRes.rows[0].low_stock_threshold),
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/admin/products/:id
 * Soft-archives the product so historical order items retain references cleanly.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const productId = req.params.id;
    if (!isUuid(productId)) return res.status(400).json({ error: 'Invalid product ID.' });

    const archived = await query(
      `UPDATE products SET is_archived = TRUE, updated_at = NOW() WHERE id = $1 RETURNING id, name`,
      [productId]
    );
    if (archived.rows.length === 0) return res.status(404).json({ error: 'Product not found.' });

    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, details, ip_address)
       VALUES ('admin_web', $1, $2, 'product_archived', 'product', $3, $4, $5)`,
      [req.admin.id, req.admin.full_name, productId, JSON.stringify({ name: archived.rows[0].name }), req.ip]
    );

    return res.json({ archived: true, id: productId });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
