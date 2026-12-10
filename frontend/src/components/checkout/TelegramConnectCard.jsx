import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Send, CheckCircle2, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, getApiError } from '../../api/client';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';

/**
 * Reusable "Receive order updates through Telegram" card used on Checkout & Order Confirmation pages.
 * Generates a secure single-use deep link to @JuneSkinCareShopBot and polls cleanly until connected.
 */
export default function TelegramConnectCard({
  checkoutSessionId,
  onSessionCreated,
  orderId = null,
  trackingToken = null,
  initialConnected = false,
  onConnectedChange,
}) {
  const { settings } = useSettings();
  const { showToast } = useToast();
  const [connected, setConnected] = useState(initialConnected);
  const [connectionInfo, setConnectionInfo] = useState(null);
  const [deepLink, setDeepLink] = useState('');
  const [creating, setCreating] = useState(false);
  const [polling, setPolling] = useState(false);
  const sessionRef = useRef(checkoutSessionId || null);

  useEffect(() => {
    setConnected(initialConnected);
  }, [initialConnected]);

  useEffect(() => {
    if (checkoutSessionId) sessionRef.current = checkoutSessionId;
  }, [checkoutSessionId]);

  const checkStatus = async () => {
    try {
      const params = orderId
        ? { order_id: orderId, tracking_token: trackingToken }
        : sessionRef.current
        ? { checkout_session_id: sessionRef.current }
        : null;
      if (!params) return;

      const { data } = await api.get('/orders/telegram/status', { params });
      if (data.connected) {
        setConnected(true);
        setConnectionInfo(data.connection);
        setPolling(false);
        onConnectedChange?.(true, data.connection);
      }
    } catch (_) {
      // ignore transient polling errors
    }
  };

  useEffect(() => {
    if (!polling || connected) return;
    const interval = setInterval(checkStatus, 3000);
    return () => clearInterval(interval);
  }, [polling, connected, orderId, trackingToken]);

  const handleConnectClick = async () => {
    setCreating(true);
    try {
      const payload = orderId
        ? { order_id: orderId, tracking_token: trackingToken }
        : { checkout_session_id: sessionRef.current || undefined };

      const { data } = await api.post('/orders/telegram/link-session', payload);
      if (data.checkout_session_id) {
        sessionRef.current = data.checkout_session_id;
        onSessionCreated?.(data.checkout_session_id);
      }
      setDeepLink(data.deep_link_url);
      setPolling(true);
      window.open(data.deep_link_url, '_blank', 'noopener,noreferrer');
      showToast('Telegram opened — tap Start in @JuneSkinCareShopBot to complete connection.', 'info', 4500);
    } catch (err) {
      showToast(getApiError(err, 'Could not start Telegram connection.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const botUsername = settings.telegram_bot_username || 'JuneSkinCareShopBot';

  return (
    <div className="rounded-2xl border border-[#E6DCD7] bg-[#F3E9E5] p-4 sm:p-5">
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#333A34]">
              <Send className="h-4 w-4" />
            </span>
            <h3 className="font-display text-base font-bold leading-snug text-[#333A34] sm:text-lg">
              Receive order updates on Telegram
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-[#77716F]">
            Connect <span className="font-semibold text-[#333A34]">@{botUsername}</span> for instant
            order confirmation photos, payment alerts, and live delivery status.
          </p>
        </div>

        {connected ? (
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-[#BBD0BB] bg-[#DCE8DC] px-4 py-2 text-xs font-semibold text-[#333A34] sm:w-auto"
          >
            <CheckCircle2 className="h-4 w-4 text-[#333A34]" />
            Telegram Connected
            {connectionInfo?.telegram_first_name ? ` (${connectionInfo.telegram_first_name})` : ''}
          </motion.div>
        ) : (
          <button
            type="button"
            onClick={handleConnectClick}
            disabled={creating}
            className="tap-scale inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#D17E8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#BF6C78] disabled:opacity-50 sm:w-auto sm:text-sm"
          >
            <Send className="h-4 w-4" />
            {creating ? 'Generating Link...' : 'Connect Telegram'}
          </button>
        )}
      </div>

      {!connected && polling && deepLink && (
        <div className="mt-3.5 flex flex-col gap-2.5 rounded-xl border border-[#ECE4DF] bg-white p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-[#333A34]">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#D17E8A]" />
            <span>
              Tap <strong>Start</strong> inside Telegram to finish linking.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={deepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E2D4CD] bg-[#F8F6F0] px-3 py-1.5 font-semibold text-[#333A34] sm:flex-initial"
            >
              Open Bot
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={checkStatus}
              className="flex-1 rounded-lg bg-[#E8D5CE] px-3 py-1.5 font-semibold text-[#333A34] hover:bg-[#DEC3B9] sm:flex-initial"
            >
              Check Status
            </button>
          </div>
        </div>
      )}

      <div className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#77716F]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#333A34]" />
        <span>
          Optional — you can place your order without Telegram, or connect anytime for private order updates.
        </span>
      </div>
    </div>
  );
}
