/**
 * Strict order status state machine.
 * Prevents invalid jumps (e.g. pending -> delivered directly, or modifying a delivered/cancelled/rejected order).
 */

const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'rejected',
];

const ALLOWED_TRANSITIONS = {
  pending: ['confirmed', 'rejected', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  rejected: [],
};

const ORDER_STATUS_LABELS = {
  pending: 'Pending Confirmation',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
};

const PAYMENT_STATUS_LABELS = {
  pending: 'Pending',
  submitted: 'Proof Submitted (Awaiting Review)',
  verified: 'Verified',
  paid: 'Paid',
  rejected: 'Rejected',
  refunded: 'Refunded',
};

function canTransitionOrderStatus(currentStatus, nextStatus) {
  if (!ALLOWED_TRANSITIONS[currentStatus]) return false;
  return ALLOWED_TRANSITIONS[currentStatus].includes(nextStatus);
}

function getAllowedNextStatuses(currentStatus) {
  return ALLOWED_TRANSITIONS[currentStatus] || [];
}

function mapOrderStatusToShipmentStatus(orderStatus) {
  switch (orderStatus) {
    case 'pending':
    case 'confirmed':
      return 'pending';
    case 'processing':
      return 'preparing';
    case 'shipped':
      return 'shipped';
    case 'delivered':
      return 'delivered';
    case 'cancelled':
    case 'rejected':
      return 'cancelled';
    default:
      return 'pending';
  }
}

module.exports = {
  ORDER_STATUSES,
  ALLOWED_TRANSITIONS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  canTransitionOrderStatus,
  getAllowedNextStatuses,
  mapOrderStatusToShipmentStatus,
};
