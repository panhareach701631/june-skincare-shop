const express = require('express');
const { query } = require('../config/db');
const { isUuid } = require('../utils/validators');

const router = express.Router();

/**
 * GET /api/products
 * Supports search, category (slug or id), brand (slug or id), minPrice, maxPrice,
 * featured, newArrival, bestSeller, inStock, sort, page, limit.
 */
router.get('/', async (req, res, next) => {
  try {
    const {
      search = '',
      category = '',
      brand = '',
      minPrice = '',
      maxPrice = '',
      featured = '',
      newArrival = '',
      bestSeller = '',
      inStock = '',
      sort = 'featured',
      page = '1',
      limit = '24',
    } = req.query;

    const conditions = ['p.is_archived = FALSE'];
    const params = [];

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR p.short_description ILIKE $${params.length} OR p.description ILIKE $${params.length} OR b.name ILIKE $${params.length} OR c.name ILIKE $${params.length})`
      );
    }

    if (category && String(category).trim()) {
      params.push(String(category).trim());
      if (isUuid(String(category).trim())) {
        conditions.push(`p.category_id = $${params.length}`);
      } else {
        conditions.push(`c.slug = $${params.length}`);
      }
    }

    if (brand && String(brand).trim()) {
      params.push(String(brand).trim());
      if (isUuid(String(brand).trim())) {
        conditions.push(`p.brand_id = $${params.length}`);
      } else {
        conditions.push(`b.slug = $${params.length}`);
      }
    }

    if (minPrice !== '' && !Number.isNaN(Number(minPrice))) {
      params.push(Number(minPrice));
      conditions.push(`COALESCE(p.discount_price, p.price) >= $${params.length}`);
    }

    if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
      params.push(Number(maxPrice));
      conditions.push(`COALESCE(p.discount_price, p.price) <= $${params.length}`);
    }

    if (featured === 'true') conditions.push('p.is_featured = TRUE');
    if (newArrival === 'true') conditions.push('p.is_new_arrival = TRUE');
    if (bestSeller === 'true') conditions.push('p.is_best_seller = TRUE');
    if (inStock === 'true') conditions.push('COALESCE(inv.quantity, 0) > 0');

    const sortMap = {
      featured: 'p.is_featured DESC, p.is_best_seller DESC, p.created_at DESC',
      newest: 'p.created_at DESC',
      price_asc: 'COALESCE(p.discount_price, p.price) ASC, p.name ASC',
      price_desc: 'COALESCE(p.discount_price, p.price) DESC, p.name ASC',
      name_asc: 'p.name ASC',
      bestseller: 'p.is_best_seller DESC, p.created_at DESC',
    };
    const orderBy = sortMap[sort] || sortMap.featured;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(60, Math.max(1, parseInt(limit, 10) || 24));
    const offset = (pageNum - 1) * limitNum;

    const whereClause = conditions.join(' AND ');

    const countRes = await query(
      `SELECT COUNT(*)::int AS total
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN inventory inv ON inv.product_id = p.id
       WHERE ${whereClause}`,
      params
    );

    const listParams = [...params, limitNum, offset];
    const productsRes = await query(
      `SELECT p.id, p.sku, p.name, p.slug, p.price, p.discount_price, p.short_description,
              p.skin_type, p.volume_ml, p.is_featured, p.is_new_arrival, p.is_best_seller, p.created_at,
              c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
              b.id AS brand_id, b.name AS brand_name, b.slug AS brand_slug,
              COALESCE(inv.quantity, 0) AS stock_quantity,
              (SELECT pi.image_url FROM product_images pi
               WHERE pi.product_id = p.id
               ORDER BY pi.is_primary DESC, pi.display_order ASC LIMIT 1) AS primary_image
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN inventory inv ON inv.product_id = p.id
       WHERE ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams
    );

    const items = productsRes.rows.map((row) => ({
      ...row,
      price: Number(row.price),
      discount_price: row.discount_price !== null ? Number(row.discount_price) : null,
      effective_price: Number(row.discount_price !== null ? row.discount_price : row.price),
      stock_quantity: Number(row.stock_quantity),
    }));

    return res.json({
      items,
      pagination: {
        total: countRes.rows[0]?.total || 0,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil((countRes.rows[0]?.total || 0) / limitNum)),
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/products/meta/filters
 * Returns active categories and brands for Shop filters & Homepage.
 */
router.get('/meta/filters', async (_req, res, next) => {
  try {
    const [categoriesRes, brandsRes] = await Promise.all([
      query(
        `SELECT c.id, c.name, c.slug, c.description, c.image_url, c.display_order,
                COUNT(p.id) FILTER (WHERE p.is_archived = FALSE)::int AS product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         WHERE c.is_active = TRUE
         GROUP BY c.id
         ORDER BY c.display_order ASC, c.name ASC`
      ),
      query(
        `SELECT b.id, b.name, b.slug, b.country, b.description,
                COUNT(p.id) FILTER (WHERE p.is_archived = FALSE)::int AS product_count
         FROM brands b
         LEFT JOIN products p ON p.brand_id = b.id
         WHERE b.is_active = TRUE
         GROUP BY b.id
         ORDER BY b.name ASC`
      ),
    ]);

    return res.json({
      categories: categoriesRes.rows,
      brands: brandsRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/products/:idOrSlug
 * Product detail page with full gallery, ingredients, benefits, usage, skin type, stock.
 */
router.get('/:idOrSlug', async (req, res, next) => {
  try {
    const param = String(req.params.idOrSlug || '').trim();
    const byId = isUuid(param);

    const prodRes = await query(
      `SELECT p.*,
              c.name AS category_name, c.slug AS category_slug,
              b.name AS brand_name, b.slug AS brand_slug, b.country AS brand_country,
              COALESCE(inv.quantity, 0) AS stock_quantity,
              COALESCE(inv.low_stock_threshold, 5) AS low_stock_threshold
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN inventory inv ON inv.product_id = p.id
       WHERE p.is_archived = FALSE AND ${byId ? 'p.id = $1' : 'p.slug = $1'}
       LIMIT 1`,
      [param]
    );

    if (prodRes.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const product = prodRes.rows[0];
    const [imagesRes, relatedRes] = await Promise.all([
      query(
        `SELECT id, image_url, alt_text, is_primary, display_order
         FROM product_images WHERE product_id = $1
         ORDER BY is_primary DESC, display_order ASC`,
        [product.id]
      ),
      query(
        `SELECT p.id, p.name, p.slug, p.price, p.discount_price, p.short_description, p.skin_type,
                b.name AS brand_name,
                COALESCE(inv.quantity, 0) AS stock_quantity,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id
                 ORDER BY pi.is_primary DESC, pi.display_order ASC LIMIT 1) AS primary_image
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN inventory inv ON inv.product_id = p.id
         WHERE p.is_archived = FALSE AND p.id <> $1 AND p.category_id = $2
         ORDER BY p.is_best_seller DESC, p.created_at DESC
         LIMIT 4`,
        [product.id, product.category_id]
      ),
    ]);

    return res.json({
      ...product,
      price: Number(product.price),
      discount_price: product.discount_price !== null ? Number(product.discount_price) : null,
      effective_price: Number(product.discount_price !== null ? product.discount_price : product.price),
      stock_quantity: Number(product.stock_quantity),
      images: imagesRes.rows,
      primary_image: imagesRes.rows[0]?.image_url || null,
      related_products: relatedRes.rows.map((r) => ({
        ...r,
        price: Number(r.price),
        discount_price: r.discount_price !== null ? Number(r.discount_price) : null,
        effective_price: Number(r.discount_price !== null ? r.discount_price : r.price),
        stock_quantity: Number(r.stock_quantity),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
