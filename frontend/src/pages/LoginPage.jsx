import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, ArrowRight, AlertCircle, UserCheck, Send, ExternalLink } from 'lucide-react';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { getApiError } from '../api/client';
import PageTransition from '../components/common/PageTransition';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    customer,
    login,
    loginWithTelegramMiniApp,
    loading,
    isTelegramMiniApp,
    telegramAuthenticating,
    authError,
  } = useCustomerAuth();
  const { settings } = useSettings();
  const { showToast } = useToast();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const redirectTo = location.state?.from || '/account';
  const botUsername = (settings.telegram_bot_username || 'JuneSkinCareShopBot').replace(/^@/, '');

  if (!loading && customer) {
    return <Navigate to={redirectTo} replace />;
  }

  const handleTelegramSignIn = async () => {
    setError('');
    try {
      const signedIn = await loginWithTelegramMiniApp();
      showToast(`Signed in via Telegram as ${signedIn.full_name}!`);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message || 'Telegram sign-in failed. Please try again.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Please enter your email or phone number and password.');
      return;
    }

    setSubmitting(true);
    try {
      const signedIn = await login(identifier.trim(), password);
      showToast(`Welcome back, ${signedIn.full_name}!`);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(getApiError(err, 'Invalid credentials. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = error || authError;

  return (
    <PageTransition>
      <div className="mx-auto max-w-md px-4 py-8 sm:py-14">
        <div className="card-surface p-5 sm:p-8">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3E9E5] text-[#D17E8A]">
              <UserCheck className="h-6 w-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[#333A34]">Customer Sign In</h1>
            <p className="mt-1.5 text-sm text-[#77716F]">
              View your orders, track deliveries, and save your shipping address.
            </p>
          </div>

          {/* Telegram Mini App One-Tap Sign-In or Deep Link */}
          <div className="mt-5 rounded-2xl border border-[#C6DEC9] bg-[#F3FAF4] p-4">
            {isTelegramMiniApp ? (
              <div className="space-y-2.5 text-center">
                <p className="text-xs font-semibold text-[#213D29]">
                  Telegram Mini App Detected
                </p>
                <button
                  type="button"
                  disabled={telegramAuthenticating}
                  onClick={handleTelegramSignIn}
                  className="tap-scale flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#3F6E4D] px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#31583D] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {telegramAuthenticating ? 'Verifying Telegram Account...' : 'Continue with Telegram'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#213D29]">Using Telegram?</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#3F6E4D]">
                    Open our Telegram Mini App for automatic one-tap login and instant order updates.
                  </p>
                </div>
                <a
                  href={`https://t.me/${botUsername}`}
                  target="_blank"
                  rel="noreferrer"
                  className="tap-scale inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#3F6E4D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#31583D]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Open Bot
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
              </div>
            )}
          </div>

          <div className="my-5 flex items-center gap-3 text-xs text-[#77716F]">
            <span className="h-px flex-1 bg-[#ECE4DF]" />
            <span>or sign in with email / phone</span>
            <span className="h-px flex-1 bg-[#ECE4DF]" />
          </div>

          {displayError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                Email or Phone Number
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77716F]" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="you@example.com or 012 345 678"
                  className="input-field pl-10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#333A34]">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#77716F]" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="input-field pl-10"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="tap-scale flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#D17E8A] px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#BF6C78] disabled:opacity-50"
            >
              {submitting ? 'Signing In...' : 'Sign In'}
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <div className="mt-6 space-y-3 border-t border-[#F3E9E5] pt-5 text-center text-sm">
            <p className="text-[#77716F]">
              New to June Skincare Shop?{' '}
              <Link to="/register" className="font-semibold text-[#CE7B88] hover:underline">
                Create an account
              </Link>
            </p>
            <p className="text-xs text-[#77716F]">
              Prefer not to sign in?{' '}
              <Link to="/shop" className="font-medium text-[#333A34] underline">
                Continue shopping as guest
              </Link>
            </p>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
