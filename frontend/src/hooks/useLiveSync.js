import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE } from '../api/client';

const LIVE_EVENTS = [
  'order_created',
  'order_updated',
  'payment_submitted',
  'payment_updated',
  'history_cleared',
];

/**
 * Real-time sync hook combining:
 * 1. Instant Server-Sent Events (SSE) pushes from backend (/api/realtime/events)
 * 2. Silent fallback auto-polling when SSE is reconnecting
 * 3. Instant sync on tab focus / visibility return & global manual refresh button
 */
export function useLiveSync({
  scope,
  trackingToken = '',
  enabled = true,
  onSync,
  onEvent,
  fallbackPollMs = 15000,
}) {
  const [isLive, setIsLive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(() => new Date());

  const onSyncRef = useRef(onSync);
  const onEventRef = useRef(onEvent);
  const isLiveRef = useRef(false);

  useEffect(() => {
    onSyncRef.current = onSync;
  }, [onSync]);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const runSync = useCallback(async ({ silent = false } = {}) => {
    if (!onSyncRef.current) return;
    if (!silent) setRefreshing(true);
    try {
      await onSyncRef.current({ silent });
      setLastUpdated(new Date());
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  // Connect SSE stream
  useEffect(() => {
    if (!enabled || !scope || typeof EventSource === 'undefined') {
      setIsLive(false);
      isLiveRef.current = false;
      return undefined;
    }

    let queryStr = '';
    if (scope === 'admin') {
      const token = localStorage.getItem('june_admin_token');
      if (!token) return undefined;
      queryStr = `scope=admin&token=${encodeURIComponent(token)}`;
    } else if (scope === 'customer') {
      const token = localStorage.getItem('june_customer_token');
      if (!token) return undefined;
      queryStr = `scope=customer&token=${encodeURIComponent(token)}`;
    } else if (scope === 'order') {
      if (!trackingToken) return undefined;
      queryStr = `scope=order&tracking_token=${encodeURIComponent(trackingToken)}`;
    } else {
      return undefined;
    }

    let es;
    try {
      es = new EventSource(`${API_BASE}/realtime/events?${queryStr}`);
    } catch (_) {
      return undefined;
    }

    const handleConnected = () => {
      setIsLive(true);
      isLiveRef.current = true;
    };

    const handleError = () => {
      setIsLive(false);
      isLiveRef.current = false;
    };

    const listeners = [];
    es.addEventListener('connected', handleConnected);
    es.onerror = handleError;

    for (const evtName of LIVE_EVENTS) {
      const fn = (e) => {
        let payload = {};
        try {
          payload = JSON.parse(e.data || '{}');
        } catch (_) {
          // noop
        }
        if (onEventRef.current) {
          onEventRef.current(evtName, payload);
        }
        runSync({ silent: true });
      };
      es.addEventListener(evtName, fn);
      listeners.push([evtName, fn]);
    }

    return () => {
      setIsLive(false);
      isLiveRef.current = false;
      es.removeEventListener('connected', handleConnected);
      for (const [evtName, fn] of listeners) {
        es.removeEventListener(evtName, fn);
      }
      es.close();
    };
  }, [enabled, scope, trackingToken, runSync]);

  // Quiet fallback polling + sync on tab return + global admin refresh button
  useEffect(() => {
    if (!enabled) return undefined;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runSync({ silent: true });
      }
    };

    const handleGlobalRefresh = () => {
      runSync({ silent: false });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('june:manual-refresh', handleGlobalRefresh);

    let timer = null;
    if (fallbackPollMs > 0) {
      timer = setInterval(() => {
        if (document.visibilityState === 'visible' && !isLiveRef.current) {
          runSync({ silent: true });
        }
      }, fallbackPollMs);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('june:manual-refresh', handleGlobalRefresh);
      if (timer) clearInterval(timer);
    };
  }, [enabled, fallbackPollMs, runSync]);

  return {
    isLive,
    lastUpdated,
    refreshing,
    triggerRefresh: () => runSync({ silent: false }),
  };
}
