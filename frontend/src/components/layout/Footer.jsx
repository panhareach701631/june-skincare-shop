import React from 'react';
import { Link } from 'react-router-dom';
import { Leaf, Phone, Mail, Send } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';

export default function Footer() {
  const { settings } = useSettings();
  const botUsername = settings.telegram_bot_username || 'JuneSkinCareShopBot';

  return (
    <footer className="mt-16 border-t border-[#ECE4DF] bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-3">
            <Link to="/" className="inline-flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#333A34]">
                <Leaf className="h-4 w-4" />
              </span>
              <span className="font-display text-lg font-bold text-[#333A34]">
                {settings.shop_name || 'June Skincare Shop'}
              </span>
            </Link>
            <p className="text-sm leading-relaxed text-[#77716F]">
              Simple, everyday skincare with easy guest checkout and real-time order updates on Telegram.
            </p>
          </div>

          <div>
            <h4 className="mb-3 font-display text-sm font-bold text-[#333A34]">Quick Links</h4>
            <ul className="space-y-2 text-sm text-[#77716F]">
              <li><Link to="/shop" className="transition-colors hover:text-[#333A34]">All Products</Link></li>
              <li><Link to="/track" className="transition-colors hover:text-[#333A34]">Track Order</Link></li>
              <li><Link to="/cart" className="transition-colors hover:text-[#333A34]">Shopping Cart</Link></li>
              <li><Link to="/about" className="transition-colors hover:text-[#333A34]">About Us</Link></li>
              <li><Link to="/contact" className="transition-colors hover:text-[#333A34]">Contact Us</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="mb-3 font-display text-sm font-bold text-[#333A34]">Contact</h4>
            <ul className="space-y-2.5 text-sm text-[#77716F]">
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-[#333A34]" />
                <span>{settings.shop_phone}</span>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-[#333A34]" />
                <span>{settings.shop_email}</span>
              </li>
              <li>
                <a
                  href={`https://t.me/${botUsername}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 font-medium text-[#333A34] hover:underline"
                >
                  <Send className="h-4 w-4 shrink-0" />
                  @{botUsername}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-[#F3E9E5] pt-5 text-xs text-[#77716F] sm:flex-row">
          <p>© {new Date().getFullYear()} {settings.shop_name || 'June Skincare Shop'}</p>
          <div className="flex items-center gap-4">
            <span>Guest Checkout • COD & KHQR</span>
            <Link to="/admin/login" className="hover:text-[#333A34]">
              Admin Portal
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
