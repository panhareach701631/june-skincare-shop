import React from 'react';

export function ProductCardSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-[#EAE6E1] bg-white p-2.5 sm:p-3.5">
      <div className="aspect-square w-full rounded-xl bg-[#F3F1EE]" />
      <div className="space-y-2 pt-3">
        <div className="h-4 w-4/5 rounded-full bg-[#F3F1EE]" />
        <div className="h-4 w-1/2 rounded-full bg-[#F3E9E5]" />
        <div className="h-9 w-full rounded-xl bg-[#F3E9E5]" />
      </div>
    </div>
  );
}

export function ProductGridSkeleton({ count = 4 }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <ProductCardSkeleton key={idx} />
      ))}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="aspect-square rounded-3xl bg-[#F3F1EE]" />
        <div className="space-y-4 py-4">
          <div className="h-4 w-28 rounded-full bg-[#F3F1EE]" />
          <div className="h-9 w-3/4 rounded-xl bg-[#F3F1EE]" />
          <div className="h-6 w-24 rounded-full bg-[#F3E9E5]" />
          <div className="h-24 w-full rounded-2xl bg-white" />
          <div className="h-12 w-48 rounded-xl bg-[#F3E9E5]" />
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="animate-pulse space-y-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 w-full rounded-xl bg-[#F3F1EE]" />
      ))}
    </div>
  );
}
