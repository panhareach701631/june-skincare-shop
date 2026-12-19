import React, { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Boxes,
  Users,
  CreditCard,
  Truck,
  BarChart3,
  Settings,
  MoreHorizontal,
  LogOut,
  Leaf,
  ExternalLink,
  X,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { useAdminAuth } from '../../context/AdminAuthContext';

const DESKTOP_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/orders', label: 'Orders', icon: ShoppingCart },
  { to: '/admin/products', label: 'Products', icon: Package },
  { to: '/admin/inventory', label: 'Inventory', icon: Boxes },
  { to: '/admin/customers', label: 'Customers', icon: Users },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard },
  { to: '/admin/delivery', label: 'Delivery Fees', icon: Truck },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/orders', label: 'Orders', icon: ShoppingCart },
  { to: '/admin/products', label: 'Products', icon: Package },
  { to: '/admin/customers', label: 'Customers', icon: Users },
];

const MORE_MENU_LINKS = [
  { to: '/admin/inventory', label: 'Inventory & Stock Alerts', description: 'Update stock quantities and low-stock limits', icon: Boxes },
  { to: '/admin/payments', label: 'KHQR & COD Payments', description: 'Review payment receipts and verify transfers', icon: CreditCard },
  { to: '/admin/delivery', label: 'Delivery Zones & Fees', description: 'Manage provinces, fees, and free delivery rules', icon: Truck },
  { to: '/admin/reports', label: 'Sales Reports & Export', description: 'Revenue charts, Excel & PDF reports', icon: BarChart3 },
  { to: '/admin/settings', label: 'Shop & Telegram Settings', description: 'Store details, KHQR image, and Telegram bot', icon: Settings },
];

const MORE_PATHS = new Set(MORE_MENU_LINKS.map((item) => item.to));

export default function AdminLayout() {
  const { admin, loading, logout } = useAdminAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#647268]">
        Verifying administrator session...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/admin/login" replace />;
  }

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const isMoreRouteActive = MORE_PATHS.has(location.pathname);
  const currentSection =
    DESKTOP_NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))
      ?.label || 'Admin';

  return (
    <div className="flex min-h-screen bg-[#F7FAF8] text-[#1F2922]">
      {/* Desktop Sidebar (lg and up) */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#E4ECE6] bg-white lg:block">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-16 items-center gap-2.5 border-b border-[#E4ECE6] px-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#213D29]">
              <Leaf className="h-4 w-4" />
            </span>
            <div>
              <p className="font-display text-base font-bold leading-none text-[#1F2922]">
                June Skincare
              </p>
              <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-[#647268]">
                Admin Dashboard
              </p>
            </div>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto p-3">
            {DESKTOP_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `tap-scale flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-[#DCE8DC] font-semibold text-[#1D3B26]'
                        : 'text-[#647268] hover:bg-[#F1F7F2] hover:text-[#1F2922]'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="border-t border-[#E4ECE6] p-4">
            <div className="mb-3 rounded-xl bg-[#F3F8F4] px-3 py-2.5">
              <p className="truncate text-xs font-semibold text-[#1F2922]">{admin.full_name}</p>
              <p className="truncate text-[11px] text-[#647268]">{admin.email}</p>
            </div>
            <div className="flex flex-col gap-1">
              <Link
                to="/"
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#647268] hover:bg-[#F1F7F2] hover:text-[#1F2922]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View Storefront
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile/Tablet Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#E4ECE6] bg-white/95 px-4 backdrop-blur-sm lg:hidden">
          <Link to="/admin" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#213D29]">
              <Leaf className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="font-display text-sm font-bold text-[#1F2922]">{currentSection}</p>
              <p className="text-[10px] font-medium text-[#647268]">June Skincare Admin</p>
            </div>
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('june:manual-refresh'))}
              className="tap-scale inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#DCE6DE] bg-[#F3F8F4] px-2.5 py-1.5 text-xs font-semibold text-[#1D3B26] hover:bg-[#E5F0E7]"
              aria-label="Refresh page data"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#3F6E4D]" />
              <span>Refresh</span>
            </button>
            <Link
              to="/"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE6DE] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F2922] hover:bg-[#F1F7F2]"
            >
              <span>Shop</span>
              <ExternalLink className="h-3.5 w-3.5 text-[#3F6E4D]" />
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 pb-24 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-10 lg:pt-8">
          <Outlet />
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (Dashboard, Orders, Products, Customers, More) */}
      <nav
        aria-label="Mobile admin navigation"
        className="no-print fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4ECE6] bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center gap-1">
          {MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `tap-scale flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors ${
                    isActive && !moreOpen
                      ? 'bg-[#E5F0E7] font-semibold text-[#1D3B26]'
                      : 'text-[#647268] hover:text-[#1F2922]'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{tab.label}</span>
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors ${
              moreOpen || isMoreRouteActive
                ? 'bg-[#E5F0E7] font-semibold text-[#1D3B26]'
                : 'text-[#647268] hover:text-[#1F2922]'
            }`}
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet Menu */}
      <AnimatePresence>
        {moreOpen && (
          <div className="no-print fixed inset-0 z-50 flex items-end justify-center lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMoreOpen(false)}
              className="fixed inset-0 bg-[#1F2922]/35"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="relative z-10 w-full max-w-lg rounded-t-3xl border-t border-[#E4ECE6] bg-white p-5 pb-8 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-[#1F2922]">
                    More Store Controls
                  </h3>
                  <p className="text-xs text-[#647268]">{admin.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F8F4] text-[#1F2922]"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2">
                {MORE_MENU_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMoreOpen(false)}
                      className={`tap-scale flex items-center gap-3 rounded-2xl border p-3.5 transition-colors ${
                        active
                          ? 'border-[#BBD5C0] bg-[#E5F0E7]'
                          : 'border-[#E8EFE9] bg-white hover:bg-[#F5FAF6]'
                      }`}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DCE8DC] text-[#213D29]">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#1F2922]">{item.label}</p>
                        <p className="truncate text-xs text-[#647268]">{item.description}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#647268]" />
                    </Link>
                  );
                })}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[#E8EFE9] pt-4">
                <Link
                  to="/"
                  onClick={() => setMoreOpen(false)}
                  className="admin-btn-secondary text-xs"
                >
                  <ExternalLink className="h-4 w-4" />
                  Storefront
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="tap-scale inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
