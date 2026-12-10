import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';

const DEFAULT_SETTINGS = {
  shop_name: 'June Skincare Shop',
  shop_tagline: 'Clean botanical & clinical skincare, delivered with personal care.',
  shop_logo_url: '',
  shop_phone: '+855 12 888 999',
  shop_email: 'hello@juneskincare.shop',
  shop_address: 'Street 310, Boeung Keng Kang 1, Phnom Penh, Cambodia',
  shop_hours: 'Daily 9:00 AM - 8:00 PM',
  telegram_bot_username: import.meta.env.VITE_TELEGRAM_BOT_USERNAME || 'JuneSkinCareShopBot',
  khqr_image_url: '/uploads/seed/khqr-june.svg',
  khqr_account_name: 'JUNE SKINCARE SHOP',
  khqr_instructions: 'Scan the KHQR code, pay the exact total, and upload your receipt with transaction reference.',
  promo_banner_text: 'Free Phnom Penh inner-city delivery on orders over $45 — Live order updates via Telegram',
  social_instagram: 'https://instagram.com/juneskincareshop',
  social_facebook: 'https://facebook.com/juneskincareshop',
  social_telegram: 'https://t.me/JuneSkinCareShopBot',
};

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const refreshSettings = async () => {
    try {
      const { data } = await api.get('/settings/public');
      if (data?.settings) {
        setSettings((prev) => ({ ...prev, ...data.settings }));
      }
    } catch (_) {
      // keep graceful defaults if API temporarily unreachable
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshSettings();
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, loading, refreshSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
