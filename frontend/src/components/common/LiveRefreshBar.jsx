import React from 'react';
import { RefreshCw } from 'lucide-react';

export default function LiveRefreshBar({
  isLive = false,
  refreshing = false,
  lastUpdated = null,
  onRefresh,
  variant = 'admin', // 'admin' | 'store'
  className = '',
}) {
  const timeText = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';

  const isStore = variant === 'store';

  return (
    <div className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
          isLive
            ? 'bg-[#DCE8DC] text-[#1D3B26]'
            : 'bg-stone-100 text-[#647268]'
        }`}
        title={isLive ? 'Connected to real-time updates' : 'Auto-syncing in background'}
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isLive ? 'animate-pulse bg-[#2F7A46]' : 'bg-amber-500'
          }`}
        />
        {isLive ? 'Live' : 'Auto-Sync'}
        {timeText && <span className="hidden font-normal opacity-80 sm:inline">· {timeText}</span>}
      </span>

      <button
        type="button"
        disabled={refreshing}
        onClick={onRefresh}
        className={
          isStore
            ? 'tap-scale inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#ECE4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#333A34] hover:bg-[#F3E9E5] disabled:opacity-60'
            : 'admin-btn-secondary min-h-[34px] px-3 py-1.5 text-xs'
        }
      >
        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        {refreshing ? 'Refreshing...' : 'Refresh'}
      </button>
    </div>
  );
}
