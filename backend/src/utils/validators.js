const { normalizePhone } = require('./formatters');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val);
}

function validateCheckoutPayload(body) {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Invalid request payload.'] };
  }

  const fullName = String(body.customer_name || body.full_name || '').trim();
  if (fullName.length < 2 || fullName.length > 150) {
    errors.push('Full name must be between 2 and 150 characters.');
  }

  const rawPhone = String(body.customer_phone || body.phone || '').trim();
  const normalizedPhone = normalizePhone(rawPhone);
  if (!/^\+?\d{8,15}$/.test(normalizedPhone)) {
    errors.push('Please enter a valid phone number (8 to 15 digits).');
  }

  const address = body.delivery_address || {
    province: body.province,
    district: body.district,
    commune: body.commune,
    village: body.village,
    street: body.street,
  };

  const province = String(address.province || '').trim();
  const district = String(address.district || '').trim();
  const commune = String(address.commune || '').trim();
  const village = String(address.village || '').trim();
  const street = String(address.street || '').trim();

  if (!province) errors.push('Province is required.');
  if (!district) errors.push('District is required.');
  if (!commune) errors.push('Commune is required.');
  if (!village) errors.push('Village is required.');
  if (!street) errors.push('Street / House number is required.');

  const deliveryZoneId = body.delivery_zone_id;
  if (!isUuid(deliveryZoneId)) {
    errors.push('A valid delivery zone must be selected.');
  }

  const paymentMethod = String(body.payment_method || '').toUpperCase().trim();
  if (!['COD', 'KHQR'].includes(paymentMethod)) {
    errors.push('Payment method must be COD or KHQR.');
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    errors.push('Your shopping cart is empty.');
  } else {
    for (const item of items) {
      if (!item || !isUuid(item.product_id)) {
        errors.push('Invalid product reference in cart.');
        break;
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
        errors.push('Product quantities must be whole numbers between 1 and 100.');
        break;
      }
    }
  }

  const instructions = body.delivery_instructions
    ? String(body.delivery_instructions).trim().slice(0, 500)
    : null;

  const checkoutSessionId = body.checkout_session_id
    ? String(body.checkout_session_id).trim().slice(0, 96)
    : null;

  const transactionReference = body.transaction_reference
    ? String(body.transaction_reference).trim().slice(0, 120)
    : null;

  return {
    valid: errors.length === 0,
    errors,
    data: {
      customer_name: fullName,
      customer_phone: rawPhone,
      normalized_phone: normalizedPhone,
      delivery_zone_id: deliveryZoneId,
      delivery_address: {
        province,
        district,
        commune,
        village,
        street,
      },
      delivery_instructions: instructions,
      payment_method: paymentMethod,
      items: items.map((i) => ({
        product_id: i.product_id,
        quantity: Number(i.quantity),
      })),
      checkout_session_id: checkoutSessionId,
      transaction_reference: transactionReference,
    },
  };
}

module.exports = {
  isUuid,
  validateCheckoutPayload,
};
