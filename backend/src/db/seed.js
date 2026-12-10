const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { query, closeDb } = require('../config/db');
const { runMigrations } = require('./migrate');

async function seedDatabase({ silent = false } = {}) {
  await runMigrations();

  // 1. Default Admin Profile & Admin User
  const passwordHash = await bcrypt.hash(config.adminDefaultPassword, 10);
  const existingProfile = await query('SELECT id FROM profiles WHERE email = $1', [config.adminDefaultEmail]);
  let profileId;
  if (existingProfile.rows.length > 0) {
    profileId = existingProfile.rows[0].id;
  } else {
    const prof = await query(
      `INSERT INTO profiles (full_name, email, phone, role)
       VALUES ($1, $2, $3, 'super_admin') RETURNING id`,
      ['June Shop Administrator', config.adminDefaultEmail, '012 888 999']
    );
    profileId = prof.rows[0].id;
  }

  const firstAdminTgId = config.telegram.adminUserIds[0] ? Number(config.telegram.adminUserIds[0]) : null;
  await query(
    `INSERT INTO admin_users (profile_id, email, password_hash, full_name, role, telegram_user_id)
     VALUES ($1, $2, $3, $4, 'super_admin', $5)
     ON CONFLICT (email) DO NOTHING`,
    [profileId, config.adminDefaultEmail, passwordHash, 'June Shop Administrator', firstAdminTgId]
  );

  // 2. Categories
  const categoriesData = [
    { name: 'Body Care & Sets', slug: 'body-care-sets', description: 'Brightening body lotions, multi-vitamin creams, and value skincare bundles.', image_url: '/uploads/seed/pop-glow-lotion-jar.jpg', display_order: 1 },
    { name: 'Cleansers', slug: 'cleansers', description: 'Gentle pH-balanced foaming and gel cleansers for daily purity.', image_url: '/uploads/seed/cleanser.jpg', display_order: 2 },
    { name: 'Serums', slug: 'serums', description: 'Targeted botanical and clinical actives for glow and clarity.', image_url: '/uploads/seed/serum.jpg', display_order: 3 },
    { name: 'Sunscreens', slug: 'sunscreens', description: 'Lightweight broad-spectrum SPF protection with zero white cast.', image_url: '/uploads/seed/sunscreen.jpg', display_order: 4 },
    { name: 'Moisturizers', slug: 'moisturizers', description: 'Barrier-restoring ceramide creams and soothing gel moisturizers.', image_url: '/uploads/seed/moisturizer.jpg', display_order: 5 },
    { name: 'Toners', slug: 'toners', description: 'Hydrating essences and centella toners to calm sensitive skin.', image_url: '/uploads/seed/toner.jpg', display_order: 6 },
    { name: 'Treatments & Balms', slug: 'treatments-balms', description: 'Nourishing overnight recovery balms for eyes, lips, and dry patches.', image_url: '/uploads/seed/balm.jpg', display_order: 7 },
  ];

  const categoryMap = {};
  for (const cat of categoriesData) {
    const res = await query(
      `INSERT INTO categories (name, slug, description, image_url, display_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, image_url = EXCLUDED.image_url, display_order = EXCLUDED.display_order
       RETURNING id, slug`,
      [cat.name, cat.slug, cat.description, cat.image_url, cat.display_order]
    );
    categoryMap[res.rows[0].slug] = res.rows[0].id;
  }

  // 3. Brands
  const brandsData = [
    { name: 'Madam Chorda', slug: 'madam-chorda', country: 'Cambodia', logo_url: '/uploads/seed/pop-glow-logo.jpg', description: 'Signature POP Glow multi-vitamin body lotions, sun serums, and brightening care sets for smooth, radiant skin.' },
    { name: 'June Botanicals', slug: 'june-botanicals', country: 'South Korea', logo_url: null, description: 'Signature clean botanical skincare crafted for tropical humid climates.' },
    { name: 'CeraVe', slug: 'cerave', country: 'USA', logo_url: null, description: 'Dermatologist-developed formulas with three essential ceramides.' },
    { name: 'La Roche-Posay', slug: 'la-roche-posay', country: 'France', logo_url: null, description: 'Clinical thermal spring water care for sensitive skin.' },
    { name: 'Beauty of Joseon', slug: 'beauty-of-joseon', country: 'South Korea', logo_url: null, description: 'Modern Hanbang skincare rooted in gentle rice and botanical extracts.' },
    { name: 'Round Lab', slug: 'round-lab', country: 'South Korea', logo_url: null, description: 'Mineral-rich Dokdo and Birch Juice hydration essentials.' },
  ];

  const brandMap = {};
  for (const b of brandsData) {
    const res = await query(
      `INSERT INTO brands (name, slug, country, logo_url, description)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, logo_url = COALESCE(EXCLUDED.logo_url, brands.logo_url)
       RETURNING id, slug`,
      [b.name, b.slug, b.country, b.logo_url, b.description]
    );
    brandMap[res.rows[0].slug] = res.rows[0].id;
  }

  // 4. Products + Images + Inventory (All images are real local assets!)
  const productsData = [
    {
      sku: 'MC-POP-SET20',
      name: 'Madam Chorda POP Glow Body Lotion & Whitening Cream Set (Lotion 500g + Vitamin Cream)',
      slug: 'madam-chorda-pop-glow-body-lotion-whitening-cream-set',
      category: 'body-care-sets',
      brand: 'madam-chorda',
      price: 20.00,
      discount_price: null,
      short_description: 'Get radiant, deeply hydrated skin with the Madam Chorda POP Glow 2-Piece Set (Includes Free Delivery).',
      description: [
        'Get radiant, deeply hydrated skin with the Madam Chorda POP Glow 2-Piece Set. Formulated with multi-vitamins and intensive moisturizers, this set pairs the 500g POP Glow Body Lotion with the POP White Skin x3 Multi-Vitamins Whitening Cream to brighten dull skin, lock in moisture, and leave your body feeling soft and smooth all day.',
        '',
        'What is Included in the Set:',
        '• 1x Madam Chorda POP Glow Body Lotion (500g): Daily multi-vitamin moisturizing lotion for glowing, even-toned skin.',
        '• 1x POP White Skin x3 Multi-Vitamins Whitening Cream: Concentrated vitamin booster jar for targeted brightening and nourishment.',
        '',
        'Price: $20.00 (Includes Free Delivery).',
      ].join('\n'),
      ingredients: 'Multi-Vitamin Complex (Vitamin B3, Vitamin C, Vitamin E), Coconut Oil, Sweet Almond Oil, Aloe Vera Extract, Intensive Moisturizing Emollients, Skin-Brightening Actives.',
      benefits: [
        '• Deep Moisture: Provides long-lasting hydration and moisture lock.',
        '• Brightening: Promotes a visibly brighter, glowing, and even-toned complexion.',
        '• Nourishing: Enriched with multi-vitamins for healthy, supple skin.',
        '• For All Skin Types: Gentle, non-greasy formula suitable for daily teen and adult skincare routines.',
      ].join('\n'),
      usage_instructions: 'After showering on clean, slightly damp skin, apply Madam Chorda POP Glow Body Lotion evenly over arms, legs, and body. Blend a small amount of POP White Skin x3 Multi-Vitamins Whitening Cream onto targeted areas or mix with lotion for enhanced brightening. Use morning and evening.',
      skin_type: 'All Skin Types (Teen & Adult)',
      volume_ml: '500g Lotion + Vitamin Cream',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 35,
      images: [
        '/uploads/seed/pop-glow-set-20.jpg',
        '/uploads/seed/pop-glow-lotion-jar.jpg',
        '/uploads/seed/pop-glow-lotion-texture.jpg',
      ],
    },
    {
      sku: 'MC-POP-LOTION500',
      name: 'Madam Chorda POP Glow Body Lotion (500g)',
      slug: 'madam-chorda-pop-glow-body-lotion-500g',
      category: 'body-care-sets',
      brand: 'madam-chorda',
      price: 13.00,
      discount_price: null,
      short_description: 'Rich, creamy 500g multi-vitamin body lotion that absorbs effortlessly for deep moisture and a soft, radiant glow.',
      description: [
        'Achieve soft, smooth, and glowing skin with Madam Chorda POP Glow Body Lotion. Packed in a generous 500g tub, this rich, creamy multi-vitamin lotion absorbs effortlessly to deliver deep moisture and a radiant, healthy-looking glow.',
        '',
        'Pricing Options:',
        '• 1 Tub (500g): $13.00',
        '• 2 Tubs (500g x 2): $26.00 (Free Delivery)',
        '• 3 Tubs (500g x 3): $39.00 (Free Delivery)',
      ].join('\n'),
      ingredients: 'Multi-Vitamin Complex, Coconut Oil, Almond Oil, Aloe Vera Leaf Extract, Glycerin, Conditioning Moisturizers.',
      benefits: [
        '• Multi-Vitamin Formula: Nourishes and revitalizes skin for a naturally bright, glowing finish.',
        '• Deep Moisture: Hydrates dry skin to keep it soft and smooth throughout the day.',
        '• Rich Creamy Texture: Smooth, easily spreadable cream that leaves skin feeling comfortable without heaviness.',
        '• Generous 500g Size: Long-lasting family or daily-use tub.',
      ].join('\n'),
      usage_instructions: 'Scoop a generous amount onto palms and massage evenly across your body after bathing. Use daily, morning and night, for soft, supple, luminous skin.',
      skin_type: 'All Skin Types, Dry & Dull Skin',
      volume_ml: '500g Tub',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 50,
      images: [
        '/uploads/seed/pop-glow-lotion-promo.jpg',
        '/uploads/seed/pop-glow-lotion-jar.jpg',
        '/uploads/seed/pop-glow-lotion-texture.jpg',
      ],
    },
    {
      sku: 'MC-POP-SUNSERUM',
      name: 'POP Glow! Whitening Body Sun Serum (Glutathione + Vitamin C & B3)',
      slug: 'pop-glow-whitening-body-sun-serum',
      category: 'sunscreens',
      brand: 'madam-chorda',
      price: 5.00,
      discount_price: 4.50,
      short_description: 'Lightweight golden UV body sun serum with Glutathione, Vitamin C, and B3 for instant glow and daily sun defense.',
      description: [
        'Protect and illuminate your skin in one step with POP Glow! Whitening Body Sun Serum. Infused with Glutathione, Vitamin C, and Vitamin B3, this lightweight, fast-absorbing golden gel serum shields your body from daily UV rays while giving your skin an instant, radiant glow without feeling sticky.',
        '',
        'Bundle Tip: Also available bundled together with the 500g Body Lotion in our $18.00 Lotion + Sun Serum Full Set (Free Delivery).',
      ].join('\n'),
      ingredients: [
        '• Glutathione: Helps brighten dull skin and promote an even skin tone.',
        '• Vitamin C: Boosts radiance and protects against environmental damage.',
        '• Vitamin B3 (Niacinamide): Strengthens the skin barrier, smooths texture, and locks in hydration.',
      ].join('\n'),
      benefits: [
        '• Daily Sun Protection: Helps defend body skin against sun exposure and UV-induced darkening.',
        '• Instant & Lasting Glow: Lightweight golden serum texture absorbs quickly with zero white cast or greasiness.',
        '• Brightening & Moisturizing: Keeps skin soft, hydrated, and luminous throughout the day.',
      ].join('\n'),
      usage_instructions: 'Apply generously and evenly onto arms, neck, and exposed body skin 15 minutes before sun exposure. Reapply as needed throughout the day.',
      skin_type: 'All Skin Types',
      volume_ml: 'Body Sun Serum Tube',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 60,
      images: [
        '/uploads/seed/pop-glow-sun-serum.jpg',
        '/uploads/seed/pop-glow-set-18.jpg',
      ],
    },
    {
      sku: 'MC-POP-SET18',
      name: 'Madam Chorda POP Glow Body Lotion & Sun Serum Full Set (Lotion 500g + Sun Serum)',
      slug: 'madam-chorda-pop-glow-lotion-sun-serum-set',
      category: 'body-care-sets',
      brand: 'madam-chorda',
      price: 18.00,
      discount_price: null,
      short_description: 'Complete daytime brightening duo combining the 500g POP Glow Body Lotion and Glutathione Sun Serum (Free Delivery).',
      description: [
        'Pair deep multi-vitamin hydration with daily UV radiance in the Madam Chorda POP Glow Full Set. Ideal for everyday brightening and sun protection without heaviness or stickiness.',
        '',
        'What is Included in the Set:',
        '• 1x Madam Chorda POP Glow Body Lotion (500g): Creamy multi-vitamin moisturizing lotion.',
        '• 1x POP Glow! Whitening Body Sun Serum: Lightweight golden UV gel serum with Glutathione, Vitamin C & Vitamin B3.',
        '',
        'Price: $18.00 Full Set (Free Delivery).',
      ].join('\n'),
      ingredients: 'Glutathione, Vitamin C, Vitamin B3 (Niacinamide), Multi-Vitamin Complex, Coconut Oil, Almond Oil, Aloe Vera Extract.',
      benefits: [
        '• Brightening Skin: Dual-step hydration and glow for even-toned radiance.',
        '• Moisturizing & UV Protection: Locks in moisture while defending against daily sun exposure.',
        '• Smooth & Soft: Fast-absorbing, non-sticky comfort suited for humid weather.',
        '• Value Bundle: Complete 2-piece daily routine at $18.00 with Free Delivery.',
      ].join('\n'),
      usage_instructions: 'Apply POP Glow Body Lotion daily after showering for deep hydration, then layer POP Glow Whitening Body Sun Serum before heading outdoors.',
      skin_type: 'All Skin Types (Teen & Adult)',
      volume_ml: '500g Lotion + Sun Serum',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 40,
      images: [
        '/uploads/seed/pop-glow-set-18.jpg',
        '/uploads/seed/pop-glow-sun-serum.jpg',
        '/uploads/seed/pop-glow-lotion-jar.jpg',
      ],
    },
    {
      sku: 'JUNE-CLN-001',
      name: 'CeraVe Hydrating Gentle Cleanser',
      slug: 'cerave-hydrating-gentle-cleanser',
      category: 'cleansers',
      brand: 'cerave',
      price: 18.00,
      discount_price: 16.00,
      short_description: 'Non-foaming daily cleanser with ceramides and hyaluronic acid that cleanses without stripping moisture.',
      description: 'Developed with dermatologists, this silky non-foaming facial cleanser gently lifts away daily impurities, excess sebum, and light makeup while reinforcing your natural skin barrier with three essential ceramides and MVE slow-release hydration.',
      ingredients: 'Aqua, Glycerin, Cetearyl Alcohol, Ceramide NP, Ceramide AP, Ceramide EOP, Hyaluronic Acid, Cholesterol, Phytosphingosine.',
      benefits: 'Restores skin barrier, locks in 24-hour hydration, fragrance-free and non-comedogenic.',
      usage_instructions: 'Wet skin with lukewarm water. Massage 1-2 pumps onto face in gentle circular motions for 30 seconds, then rinse thoroughly. Use morning and evening.',
      skin_type: 'Normal, Dry, Sensitive',
      volume_ml: '236 ml',
      is_featured: true,
      is_new_arrival: false,
      is_best_seller: true,
      stock: 42,
      images: ['/uploads/seed/cleanser.jpg', '/uploads/seed/toner.jpg'],
    },
    {
      sku: 'JUNE-SPF-002',
      name: 'Daily UV Defense Relief Sunscreen SPF50+ PA++++',
      slug: 'daily-uv-defense-relief-sunscreen',
      category: 'sunscreens',
      brand: 'beauty-of-joseon',
      price: 16.00,
      discount_price: 14.00,
      short_description: 'Weightless organic rice & probiotics UV lotion with breathable satin finish and zero white cast.',
      description: 'An ultra-lightweight broad-spectrum sunscreen formulated with 30% rice extract and grain-derived probiotics to calm heat-stressed skin while shielding against UVA and UVB damage without greasiness or pilling under makeup.',
      ingredients: 'Oryza Sativa (Rice) Extract 30%, Niacinamide, Camellia Sinensis Leaf Extract, Lactobacillus Ferment, Bis-Ethylhexyloxyphenol Methoxyphenyl Triazine.',
      benefits: 'SPF50+ PA++++ protection, no white cast, calming probiotic moisture, ideal for humid weather.',
      usage_instructions: 'Apply two finger-lengths evenly across face and neck as the final step of your morning skincare routine. Reapply every 2-3 hours during direct sun exposure.',
      skin_type: 'All Skin Types, Sensitive',
      volume_ml: '50 ml',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 55,
      images: ['/uploads/seed/sunscreen.jpg'],
    },
    {
      sku: 'JUNE-SRM-003',
      name: 'Botanical Glow Vitamin C & Niacinamide Serum',
      slug: 'botanical-glow-vitamin-c-niacinamide-serum',
      category: 'serums',
      brand: 'june-botanicals',
      price: 28.00,
      discount_price: 24.00,
      short_description: 'Stabilized 10% Vitamin C + 5% Niacinamide brightening ampoule for even tone and glass-skin radiance.',
      description: 'A gentle yet potent brightening serum pairing stabilized 3-O-Ethyl Ascorbic Acid with 5% Niacinamide and green tea polyphenols to visibly fade post-blemish marks, refine pores, and restore luminosity without tingling irritation.',
      ingredients: '3-O-Ethyl Ascorbic Acid (10%), Niacinamide (5%), Centella Asiatica Extract, Sodium Hyaluronate, Panthenol, Ferulic Acid.',
      benefits: 'Brightens dullness, fades dark spots, refines skin texture, antioxidant defense.',
      usage_instructions: 'After toning, apply 3-4 drops onto clean face and neck, gently pressing into skin until absorbed. Follow with moisturizer and SPF in the morning.',
      skin_type: 'All Skin Types, Dull & Uneven',
      volume_ml: '30 ml',
      is_featured: true,
      is_new_arrival: true,
      is_best_seller: true,
      stock: 30,
      images: ['/uploads/seed/serum.jpg'],
    },
    {
      sku: 'JUNE-MST-004',
      name: 'Barrier Repair Ceramide Velvet Cream',
      slug: 'barrier-repair-ceramide-velvet-cream',
      category: 'moisturizers',
      brand: 'la-roche-posay',
      price: 26.00,
      discount_price: null,
      short_description: 'Deeply comforting ceramide & panthenol cream that calms redness and seals in lasting moisture.',
      description: 'A cushiony, fast-absorbing barrier cream enriched with 5% Panthenol, Madecassoside, and bio-identical ceramides to soothe compromised, flaky, or over-exfoliated skin overnight.',
      ingredients: 'Panthenol (5%), Madecassoside, Ceramide NP, Squalane, Butyrospermum Parkii (Shea) Butter, Thermal Spring Water.',
      benefits: 'Calms visible redness, repairs moisture barrier, non-greasy velvety finish.',
      usage_instructions: 'Scoop a pearl-sized amount and smooth evenly over face and neck morning and night after serum.',
      skin_type: 'Dry, Sensitive, Combination',
      volume_ml: '50 ml',
      is_featured: true,
      is_new_arrival: false,
      is_best_seller: true,
      stock: 25,
      images: ['/uploads/seed/moisturizer.jpg'],
    },
    {
      sku: 'JUNE-TNR-005',
      name: 'Centella & Green Tea Soothing Essence Toner',
      slug: 'centella-green-tea-soothing-essence-toner',
      category: 'toners',
      brand: 'round-lab',
      price: 19.50,
      discount_price: 17.50,
      short_description: 'Cooling botanical toner with Jeju green tea and 4-Cica complex to balance oil and calm irritation.',
      description: 'Formulated with cold-brewed Jeju green tea water and pure Centella Asiatica extract, this featherlight essence toner floods dehydrated skin with calm hydration and preps skin for optimal serum absorption.',
      ingredients: 'Camellia Sinensis Leaf Water, Centella Asiatica Extract, Asiaticoside, Madecassic Acid, Beta-Glucan, Allantoin.',
      benefits: 'Instantly cools and hydrates, balances sebum, minimizes redness, alcohol-free.',
      usage_instructions: 'Pour a few drops into palms or onto a cotton pad and pat gently across clean skin immediately after cleansing.',
      skin_type: 'Oily, Combination, Acne-Prone, Sensitive',
      volume_ml: '200 ml',
      is_featured: false,
      is_new_arrival: true,
      is_best_seller: false,
      stock: 36,
      images: ['/uploads/seed/toner.jpg'],
    },
    {
      sku: 'JUNE-BLM-006',
      name: 'Overnight Botanical Recovery Lip & Eye Balm',
      slug: 'overnight-botanical-recovery-balm',
      category: 'treatments-balms',
      brand: 'june-botanicals',
      price: 21.00,
      discount_price: 18.50,
      short_description: 'Cushiony botanical squalane & peptide recovery balm for delicate eye contours and parched lips.',
      description: 'A restorative multi-purpose overnight balm infused with olive-derived squalane, peptides, and chamomile oil that melts on contact to smooth fine dehydration lines and soften chapped lips by morning.',
      ingredients: 'Squalane, Palmitoyl Tripeptide-1, Chamomilla Recutita Flower Oil, Ceramide NG, Jojoba Seed Oil, Tocopherol.',
      benefits: 'Plumps dry fine lines, deeply softens lips, gentle enough for delicate eye contours.',
      usage_instructions: 'Use the included ceramic spatula to apply a thin layer around the eye area or onto lips as the final step of your evening routine.',
      skin_type: 'All Skin Types, Dry',
      volume_ml: '20 ml',
      is_featured: false,
      is_new_arrival: true,
      is_best_seller: false,
      stock: 18,
      images: ['/uploads/seed/balm.jpg'],
    },
    {
      sku: 'JUNE-CLN-007',
      name: 'Pure Sage Amino Foaming Gel Cleanser',
      slug: 'pure-sage-amino-foaming-gel-cleanser',
      category: 'cleansers',
      brand: 'june-botanicals',
      price: 15.00,
      discount_price: null,
      short_description: 'Micro-bubble amino acid gel wash with sage leaf extract for refreshed, balanced pores.',
      description: 'A pH 5.5 amino acid gel cleanser that transforms into an airy micro-foam to remove sunscreen, city pollution, and excess oil while leaving skin soft and supple.',
      ingredients: 'Sodium Cocoyl Glycinate, Salvia Officinalis (Sage) Leaf Extract, Green Tea Extract, Glycerin, Betaine.',
      benefits: 'Deep yet gentle pore cleansing, maintains skin pH 5.5, zero tight after-feel.',
      usage_instructions: 'Lather a small amount with water, massage gently over damp skin, and rinse clean.',
      skin_type: 'Oily, Combination, Normal',
      volume_ml: '150 ml',
      is_featured: false,
      is_new_arrival: false,
      is_best_seller: false,
      stock: 4, // Intentionally low stock to showcase Low Stock Alerts in Admin Dashboard!
      images: ['/uploads/seed/cleanser.jpg'],
    },
    {
      sku: 'JUNE-SRM-008',
      name: 'Deep Birch Hydration Hyaluronic Ampoule',
      slug: 'deep-birch-hydration-hyaluronic-ampoule',
      category: 'serums',
      brand: 'round-lab',
      price: 23.00,
      discount_price: 20.00,
      short_description: 'Multi-molecular hyaluronic acid and silver birch sap serum for plump, dewy hydration.',
      description: 'Infused with mineral-rich Korean birch tree sap and 5 weights of hyaluronic acid, this cooling gel-serum replenishes deep moisture reserves without heaviness.',
      ingredients: 'Betula Platyphylla Japonica Juice, Hydrolyzed Hyaluronic Acid, Sodium Hyaluronate, Panthenol, Dipotassium Glycyrrhizate.',
      benefits: 'Multi-layer hydration, plumps dehydrated skin, layers smoothly under sunscreen.',
      usage_instructions: 'Apply 2-3 drops onto slightly damp skin after toner and pat gently until absorbed.',
      skin_type: 'All Skin Types, Dehydrated',
      volume_ml: '50 ml',
      is_featured: false,
      is_new_arrival: true,
      is_best_seller: false,
      stock: 22,
      images: ['/uploads/seed/serum.jpg'],
    },
  ];

  for (const p of productsData) {
    const prodRes = await query(
      `INSERT INTO products (
         sku, name, slug, category_id, brand_id, price, discount_price,
         short_description, description, ingredients, benefits, usage_instructions,
         skin_type, volume_ml, is_featured, is_new_arrival, is_best_seller
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (sku) DO UPDATE SET
         name = EXCLUDED.name,
         price = EXCLUDED.price,
         discount_price = EXCLUDED.discount_price,
         short_description = EXCLUDED.short_description,
         description = EXCLUDED.description,
         ingredients = EXCLUDED.ingredients,
         benefits = EXCLUDED.benefits,
         usage_instructions = EXCLUDED.usage_instructions,
         skin_type = EXCLUDED.skin_type,
         volume_ml = EXCLUDED.volume_ml,
         is_featured = EXCLUDED.is_featured,
         is_new_arrival = EXCLUDED.is_new_arrival,
         is_best_seller = EXCLUDED.is_best_seller
       RETURNING id`,
      [
        p.sku,
        p.name,
        p.slug,
        categoryMap[p.category],
        brandMap[p.brand],
        p.price,
        p.discount_price,
        p.short_description,
        p.description,
        p.ingredients,
        p.benefits,
        p.usage_instructions,
        p.skin_type,
        p.volume_ml,
        p.is_featured,
        p.is_new_arrival,
        p.is_best_seller,
      ]
    );

    const productId = prodRes.rows[0].id;

    // Seed images if none exist yet for this product
    const existingImgs = await query('SELECT id FROM product_images WHERE product_id = $1', [productId]);
    if (existingImgs.rows.length === 0) {
      for (let i = 0; i < p.images.length; i++) {
        await query(
          `INSERT INTO product_images (product_id, image_url, alt_text, is_primary, display_order)
           VALUES ($1, $2, $3, $4, $5)`,
          [productId, p.images[i], p.name, i === 0, i]
        );
      }
    }

    // Seed inventory
    await query(
      `INSERT INTO inventory (product_id, quantity, low_stock_threshold)
       VALUES ($1, $2, 5)
       ON CONFLICT (product_id) DO NOTHING`,
      [productId, p.stock]
    );
  }

  // 5. Delivery Zones (Cambodia Provinces & Phnom Penh Zones)
  const zonesData = [
    { province: 'Phnom Penh', zone_name: 'Phnom Penh Inner City', delivery_fee: 1.50, free_delivery_threshold: 45.00, estimated_days: 'Same day - 24 hours' },
    { province: 'Phnom Penh', zone_name: 'Phnom Penh Outer Districts', delivery_fee: 2.00, free_delivery_threshold: 50.00, estimated_days: '1 business day' },
    { province: 'Kandal', zone_name: 'Kandal Province', delivery_fee: 2.00, free_delivery_threshold: 55.00, estimated_days: '1-2 business days' },
    { province: 'Siem Reap', zone_name: 'Siem Reap City & Province', delivery_fee: 2.50, free_delivery_threshold: 60.00, estimated_days: '1-2 business days' },
    { province: 'Preah Sihanouk', zone_name: 'Sihanoukville', delivery_fee: 2.50, free_delivery_threshold: 60.00, estimated_days: '1-2 business days' },
    { province: 'Battambang', zone_name: 'Battambang Province', delivery_fee: 2.50, free_delivery_threshold: 60.00, estimated_days: '2 business days' },
    { province: 'Kampot', zone_name: 'Kampot & Kep', delivery_fee: 2.50, free_delivery_threshold: 60.00, estimated_days: '2 business days' },
    { province: 'Other Provinces', zone_name: 'Nationwide Provincial Express', delivery_fee: 3.00, free_delivery_threshold: 70.00, estimated_days: '2-3 business days' },
  ];

  for (const z of zonesData) {
    await query(
      `INSERT INTO delivery_zones (province, zone_name, delivery_fee, free_delivery_threshold, estimated_days, is_enabled)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (province, zone_name) DO NOTHING`,
      [z.province, z.zone_name, z.delivery_fee, z.free_delivery_threshold, z.estimated_days]
    );
  }

  // 6. Shop Settings
  const settingsData = [
    { key: 'shop_name', value: 'June Skincare Shop', description: 'Storefront brand name', is_public: true },
    { key: 'shop_tagline', value: 'Clean botanical & clinical skincare, delivered with personal care.', description: 'Brand subtitle', is_public: true },
    { key: 'shop_logo_url', value: '', description: 'Optional custom shop logo URL', is_public: true },
    { key: 'shop_phone', value: '+855 12 888 999', description: 'Store customer care phone', is_public: true },
    { key: 'shop_email', value: 'hello@juneskincare.shop', description: 'Store contact email', is_public: true },
    { key: 'shop_address', value: 'Street 310, Boeung Keng Kang 1, Chamkar Mon, Phnom Penh, Cambodia', description: 'Physical store address', is_public: true },
    { key: 'shop_hours', value: 'Daily 9:00 AM - 8:00 PM', description: 'Operating hours', is_public: true },
    { key: 'telegram_bot_username', value: config.telegram.botUsername || 'JuneSkinCareShopBot', description: 'Customer Telegram Bot username', is_public: true },
    { key: 'khqr_image_url', value: '/uploads/seed/khqr-june.svg', description: 'Shop KHQR payment QR code image', is_public: true },
    { key: 'khqr_account_name', value: 'JUNE SKINCARE SHOP', description: 'KHQR recipient account name', is_public: true },
    { key: 'khqr_instructions', value: 'Scan the KHQR code with ABA, ACLEDA, or any Bakong banking app, transfer the exact order total, then upload your payment receipt and transaction reference for verification.', description: 'KHQR payment guidance', is_public: true },
    { key: 'promo_banner_text', value: 'Free Phnom Penh inner-city delivery on orders over $45 — Instant order updates on Telegram', description: 'Top announcement banner', is_public: true },
    { key: 'social_instagram', value: 'https://instagram.com/juneskincareshop', description: 'Instagram link', is_public: true },
    { key: 'social_facebook', value: 'https://facebook.com/juneskincareshop', description: 'Facebook link', is_public: true },
    { key: 'social_telegram', value: `https://t.me/${config.telegram.botUsername || 'JuneSkinCareShopBot'}`, description: 'Telegram contact link', is_public: true },
  ];

  for (const s of settingsData) {
    await query(
      `INSERT INTO settings (key, value, description, is_public)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO NOTHING`,
      [s.key, s.value, s.description, s.is_public]
    );
  }

  if (!silent) {
    console.log('[seed] June Skincare Shop seeded successfully.');
    console.log(`[seed] Default Admin: ${config.adminDefaultEmail} / ${config.adminDefaultPassword}`);
  }
}

if (require.main === module) {
  seedDatabase()
    .then(() => closeDb())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}

module.exports = { seedDatabase };
