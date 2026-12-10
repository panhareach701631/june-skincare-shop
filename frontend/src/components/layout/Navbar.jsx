import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ShoppingCart, Menu, X, Leaf, User } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useSettings } from '../../context/SettingsContext';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { resolveAssetUrl } from '../../api/client';

const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/shop', label: 'Shop' },
  { to: '/track', label: 'Track Order' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
];

export default function Navbar() {
  const { summary, setIsDrawerOpen, lastAddedAt } = useCart();
  const { settings } = useSettings();
  const { customer } = useCustomerAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!lastAddedAt) return;
    setCartBump(true);
    const t = setTimeout(() => setCartBump(false), 300);
    return () => clearTimeout(t);
  }, [lastAddedAt]);

  return (
    <header className="sticky top-0 z-40 border-b border-[#EFECE8] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:h-16 sm:px-6">
        <Link to="/" className="tap-scale flex items-center gap-2">
          {settings.shop_logo_url ? (
            <img
              src={resolveAssetUrl(settings.shop_logo_url)}
              alt={settings.shop_name}
              className="h-8 w-8 rounded-full object-cover sm:h-9 sm:w-9"
            />
          ) : (
            <span className="hidden h-9 w-9 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#333A34] sm:flex">
              <Leaf className="h-4 w-4" />
            </span>
          )}
          <span className="font-display text-lg font-bold tracking-tight text-[#222623] sm:text-xl">
            {settings.shop_name || 'June Skincare Shop'}
          </span>
        </Link>

        <nav className="hidden items-center gap-1.5 md:flex">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `tap-scale rounded-xl px-3.5 py-2 text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-[#E8D5CE] font-semibold text-[#333A34]'
                    : 'text-[#77716F] hover:bg-[#F3E9E5] hover:text-[#333A34]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Customer Account / Sign In Button */}
          <Link
            to={customer ? '/account' : '/login'}
            className="tap-scale inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#ECE4DF] bg-white px-2.5 py-2 text-xs font-semibold text-[#333A34] hover:bg-[#F3E9E5] sm:min-h-[42px] sm:px-3.5 sm:text-sm"
            aria-label={customer ? 'My Account' : 'Sign In'}
          >
            <User className="h-4 w-4 shrink-0 text-[#D17E8A]" />
            <span className="hidden max-w-[96px] truncate sm:inline">
              {customer ? customer.full_name.split(' ')[0] : 'Sign In'}
            </span>
          </Link>

          {/* Mobile Cart Icon (clean trolley icon matching mobile reference) + Desktop Cart Button */}
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className={`relative inline-flex items-center justify-center rounded-xl p-2 text-[#222623] hover:bg-[#F3E9E5] sm:min-h-[42px] sm:gap-2 sm:bg-[#E8D5CE] sm:px-3.5 sm:py-2 sm:text-sm sm:font-semibold sm:text-[#333A34] sm:hover:bg-[#DEC3B9] ${
              cartBump ? 'scale-110' : ''
            }`}
            aria-label="Open shopping cart"
          >
            <ShoppingCart className="h-6 w-6 sm:h-4 sm:w-4" strokeWidth={2} />
            <span className="hidden sm:inline">Cart</span>
            {summary.itemCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D17E8A] px-1 text-[10px] font-bold text-white sm:static sm:h-5 sm:min-w-[20px] sm:bg-white sm:px-1.5 sm:text-xs sm:text-[#333A34]">
                {summary.itemCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#222623] hover:bg-[#F3E9E5] md:hidden"
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden border-t border-[#ECE4DF] bg-white md:hidden"
          >
            <nav className="flex flex-col space-y-1 px-4 py-3">
              {NAV_LINKS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `tap-scale rounded-xl px-4 py-2.5 text-sm font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-[#E8D5CE] font-semibold text-[#333A34]'
                        : 'text-[#333A34] hover:bg-[#F3E9E5]'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <Link
                to={customer ? '/account' : '/login'}
                className="tap-scale rounded-xl px-4 py-2.5 text-sm font-medium text-[#333A34] hover:bg-[#F3E9E5]"
              >
                {customer ? `My Account (${customer.full_name.split(' ')[0]})` : 'Sign In / Create Account'}
              </Link>
              <Link
                to="/cart"
                className="tap-scale rounded-xl px-4 py-2.5 text-sm font-medium text-[#333A34] hover:bg-[#F3E9E5]"
              >
                Shopping Cart ({summary.itemCount})
              </Link>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
