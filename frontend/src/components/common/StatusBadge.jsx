import React from 'react';

const ORDER_STYLES = {
  pending: 'bg-[#F3E9E5] text-[#333A34] border-[#E8D5CE]',
  confirmed: 'bg-[#DCE8DC] text-[#333A34] border-[#C6DBC6]',
  processing: 'bg-[#E8D5CE] text-[#333A34] border-[#DEC3B9]',
  shipped: 'bg-[#EEF2F7] text-[#333A34] border-[#D5DFEC]',
  delivered: 'bg-[#DCE8DC] text-[#333A34] border-[#BBD0BB]',
  cancelled: 'bg-stone-100 text-[#77716F] border-stone-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
};

const PAYMENT_STYLES = {
  pending: 'bg-[#F3E9E5] text-[#333A34] border-[#E8D5CE]',
  submitted: 'bg-[#EEF2F7] text-[#333A34] border-[#D5DFEC]',
  verified: 'bg-[#DCE8DC] text-[#333A34] border-[#BBD0BB]',
  paid: 'bg-[#DCE8DC] text-[#333A34] border-[#BBD0BB]',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  refunded: 'bg-stone-100 text-[#77716F] border-stone-200',
};

const LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  submitted: 'Proof Submitted',
  verified: 'Verified',
  paid: 'Paid',
  refunded: 'Refunded',
};

export default function StatusBadge({ status, type = 'order', className = '' }) {
  const palette = type === 'payment' ? PAYMENT_STYLES : ORDER_STYLES;
  const style = palette[status] || 'bg-sage-50 text-sage-800 border-sage-200';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${style} ${className}`}
    >
      {LABELS[status] || status}
    </span>
  );
}
